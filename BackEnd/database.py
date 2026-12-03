import sqlite3

from config import DATABASE_PATH


def get_connection():

    connection = sqlite3.connect(DATABASE_PATH)

    connection.row_factory = sqlite3.Row

    return connection


def initialize_database():

    connection = get_connection()

    connection.execute("""
        CREATE TABLE IF NOT EXISTS projects (

            id TEXT PRIMARY KEY,

            name TEXT NOT NULL,

            original_filename TEXT NOT NULL,

            original_path TEXT NOT NULL,

            edited_path TEXT,

            width INTEGER NOT NULL,

            height INTEGER NOT NULL,

            edit_data TEXT,

            created_at TEXT NOT NULL,

            updated_at TEXT NOT NULL

        )
    """)

    connection.commit()

    connection.close()