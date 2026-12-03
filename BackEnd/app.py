import os
import uuid
import json

from datetime import datetime, timezone
from pathlib import Path

from flask import (
    Flask,
    request,
    jsonify,
    send_from_directory
)

from werkzeug.utils import secure_filename

from config import (
    FRONTEND_DIR,
    ORIGINAL_DIR,
    EDITED_DIR,
    PROJECT_STORAGE_DIR,
    MAX_CONTENT_LENGTH
)

from database import (
    get_connection,
    initialize_database
)

from services.image_processing import (
    validate_image,
    apply_processing
)


app = Flask(__name__)

app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH


def current_time():

    return datetime.now(timezone.utc).isoformat()


def get_project(project_id):

    connection = get_connection()

    project = connection.execute(
        "SELECT * FROM projects WHERE id = ?",
        (project_id,)
    ).fetchone()

    connection.close()

    return project


@app.route("/")
def home():

    return send_from_directory(
        FRONTEND_DIR,
        "index.html"
    )


@app.route("/frontend/<path:filename>")
def frontend_files(filename):

    return send_from_directory(
        FRONTEND_DIR,
        filename
    )


@app.route("/api/status", methods=["GET"])
def status():

    return jsonify({
        "success": True,
        "application": "VECTRA",
        "backend": "Flask",
        "status": "Running"
    })


@app.route("/api/projects", methods=["POST"])
def create_project():

    if "image" not in request.files:
        return jsonify({
            "error": "Image is required"
        }), 400

    image_file = request.files["image"]

    if not image_file.filename:
        return jsonify({
            "error": "No image selected"
        }), 400

    try:

        width, height = validate_image(image_file)

        project_id = str(uuid.uuid4())

        original_name = secure_filename(
            image_file.filename
        )

        extension = Path(original_name).suffix.lower()

        original_filename = project_id + extension

        original_path = ORIGINAL_DIR / original_filename

        image_file.save(original_path)

        project_name = request.form.get(
            "name",
            "Untitled Project"
        ).strip()

        if not project_name:
            project_name = "Untitled Project"

        timestamp = current_time()

        connection = get_connection()

        connection.execute("""
            INSERT INTO projects (
                id,
                name,
                original_filename,
                original_path,
                edited_path,
                width,
                height,
                edit_data,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            project_id,
            project_name,
            original_name,
            str(original_path),
            None,
            width,
            height,
            json.dumps({}),
            timestamp,
            timestamp
        ))

        connection.commit()

        connection.close()

        return jsonify({
            "success": True,
            "message": "Project created successfully",
            "project_id": project_id,
            "name": project_name,
            "width": width,
            "height": height,
            "original_url": f"/api/projects/{project_id}/image/original"
        }), 201

    except ValueError as error:

        return jsonify({
            "error": str(error)
        }), 400

    except Exception:

        return jsonify({
            "error": "Unable to create project"
        }), 500


@app.route("/api/projects", methods=["GET"])
def list_projects():

    connection = get_connection()

    projects = connection.execute("""
        SELECT *
        FROM projects
        ORDER BY updated_at DESC
    """).fetchall()

    connection.close()

    result = []

    for project in projects:

        result.append({
            "id": project["id"],
            "name": project["name"],
            "width": project["width"],
            "height": project["height"],
            "created_at": project["created_at"],
            "updated_at": project["updated_at"],
            "has_edited_image": bool(project["edited_path"])
        })

    return jsonify(result)


@app.route("/api/projects/<project_id>", methods=["GET"])
def open_project(project_id):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    return jsonify({
        "id": project["id"],
        "name": project["name"],
        "width": project["width"],
        "height": project["height"],
        "original_url": f"/api/projects/{project_id}/image/original",
        "edited_url": (
            f"/api/projects/{project_id}/image/edited"
            if project["edited_path"] else None
        ),
        "edit_data": json.loads(project["edit_data"] or "{}"),
        "created_at": project["created_at"],
        "updated_at": project["updated_at"]
    })


@app.route("/api/projects/<project_id>", methods=["PUT"])
def rename_project(project_id):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    data = request.get_json(silent=True) or {}

    new_name = data.get("name", "").strip()

    if not new_name:
        return jsonify({
            "error": "Project name is required"
        }), 400

    connection = get_connection()

    connection.execute("""
        UPDATE projects
        SET name = ?, updated_at = ?
        WHERE id = ?
    """, (
        new_name,
        current_time(),
        project_id
    ))

    connection.commit()

    connection.close()

    return jsonify({
        "success": True,
        "message": "Project renamed successfully",
        "name": new_name
    })


@app.route("/api/projects/<project_id>/save", methods=["POST"])
def save_project(project_id):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    if "image" not in request.files:
        return jsonify({
            "error": "Edited image is required"
        }), 400

    image_file = request.files["image"]

    try:

        validate_image(image_file)

        edited_path = EDITED_DIR / f"{project_id}.png"

        image_file.save(edited_path)

        edit_data = request.form.get("edit_data", "{}")

        try:
            json.loads(edit_data)
        except ValueError:
            return jsonify({
                "error": "Invalid editing data"
            }), 400

        connection = get_connection()

        connection.execute("""
            UPDATE projects
            SET edited_path = ?,
                edit_data = ?,
                updated_at = ?
            WHERE id = ?
        """, (
            str(edited_path),
            edit_data,
            current_time(),
            project_id
        ))

        connection.commit()

        connection.close()

        return jsonify({
            "success": True,
            "message": "Project saved successfully"
        })

    except ValueError as error:

        return jsonify({
            "error": str(error)
        }), 400

    except Exception:

        return jsonify({
            "error": "Unable to save project"
        }), 500


@app.route("/api/projects/<project_id>/image/<image_type>", methods=["GET"])
def get_project_image(project_id, image_type):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    if image_type == "original":

        image_path = Path(project["original_path"])

    elif image_type == "edited":

        if not project["edited_path"]:
            return jsonify({
                "error": "Edited image not found"
            }), 404

        image_path = Path(project["edited_path"])

    else:

        return jsonify({
            "error": "Invalid image type"
        }), 400

    if not image_path.is_file():
        return jsonify({
            "error": "Image file not found"
        }), 404

    return send_from_directory(
        image_path.parent,
        image_path.name
    )


@app.route("/api/projects/<project_id>", methods=["DELETE"])
def delete_project(project_id):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    paths = [
        project["original_path"],
        project["edited_path"]
    ]

    connection = get_connection()

    connection.execute(
        "DELETE FROM projects WHERE id = ?",
        (project_id,)
    )

    connection.commit()

    connection.close()

    for path in paths:

        if path and os.path.isfile(path):
            os.remove(path)

    project_file = PROJECT_STORAGE_DIR / f"{project_id}.json"

    if project_file.exists():
        project_file.unlink()

    return jsonify({
        "success": True,
        "message": "Project deleted successfully"
    })


@app.route("/api/projects/<project_id>/process", methods=["POST"])
def process_project_image(project_id):

    project = get_project(project_id)

    if not project:
        return jsonify({
            "error": "Project not found"
        }), 404

    data = request.get_json(silent=True) or {}

    operation = data.get("operation")

    if operation not in {"grayscale", "blur", "sharpen"}:
        return jsonify({
            "error": "Unsupported operation"
        }), 400

    source_path = (
        Path(project["edited_path"])
        if project["edited_path"]
        else Path(project["original_path"])
    )

    output_path = EDITED_DIR / f"{project_id}_processed.png"

    try:

        apply_processing(
            source_path,
            output_path,
            operation
        )

        return jsonify({
            "success": True,
            "message": "Image processed successfully",
            "image_url": f"/api/projects/{project_id}/processed"
        })

    except ValueError as error:

        return jsonify({
            "error": str(error)
        }), 400

    except Exception:

        return jsonify({
            "error": "Image processing failed"
        }), 500


@app.route("/api/projects/<project_id>/processed", methods=["GET"])
def get_processed_image(project_id):

    image_path = EDITED_DIR / f"{project_id}_processed.png"

    if not image_path.is_file():
        return jsonify({
            "error": "Processed image not found"
        }), 404

    return send_from_directory(
        EDITED_DIR,
        image_path.name
    )


@app.errorhandler(413)
def file_too_large(error):

    return jsonify({
        "error": "Image exceeds the 20 MB upload limit"
    }), 413


if __name__ == "__main__":

    initialize_database()

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )