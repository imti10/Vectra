from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent

PROJECT_DIR = BASE_DIR.parent

FRONTEND_DIR = PROJECT_DIR / "FrontEND"

DATABASE_DIR = PROJECT_DIR / "database"

DATABASE_PATH = DATABASE_DIR / "vectra.db"

STORAGE_DIR = BASE_DIR / "storage"

ORIGINAL_DIR = STORAGE_DIR / "originals"

EDITED_DIR = STORAGE_DIR / "edited"

PROJECT_STORAGE_DIR = STORAGE_DIR / "projects"

MAX_CONTENT_LENGTH = 20 * 1024 * 1024

ALLOWED_EXTENSIONS = {
    "jpg",
    "jpeg",
    "png",
    "webp"
}

for folder in [
    DATABASE_DIR,
    ORIGINAL_DIR,
    EDITED_DIR,
    PROJECT_STORAGE_DIR
]:
    folder.mkdir(parents=True, exist_ok=True)