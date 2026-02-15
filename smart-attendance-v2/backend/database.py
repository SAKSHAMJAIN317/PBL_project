import sqlite3
from datetime import datetime

DB_NAME = "attendance.db"


def get_connection():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn


def _ensure_column(cursor, table_name, column_name, column_type):
    cursor.execute(f"PRAGMA table_info({table_name})")
    existing_columns = {row[1] for row in cursor.fetchall()}
    if column_name not in existing_columns:
        cursor.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_type}")


def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            image_hash TEXT,
            last_attendance TEXT
        )
        """
    )
    _ensure_column(cursor, "users", "image_blob", "BLOB")
    _ensure_column(cursor, "users", "registered_at", "TEXT")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS attendance_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            captured_hash TEXT NOT NULL,
            image_blob BLOB NOT NULL,
            marked_at TEXT NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_attendance_logs_user_id ON attendance_logs(user_id)"
    )

    conn.commit()
    conn.close()


def get_user(user_id):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()
    return row


def get_all_users():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT id, image_hash, last_attendance, registered_at FROM users ORDER BY id")
    rows = cursor.fetchall()
    conn.close()
    return rows


def create_user(user_id, image_hash, image_blob):
    conn = get_connection()
    cursor = conn.cursor()
    registered_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cursor.execute(
        """
        INSERT INTO users (id, image_hash, image_blob, registered_at, last_attendance)
        VALUES (?, ?, ?, ?, NULL)
        """,
        (user_id, image_hash, image_blob, registered_at),
    )
    conn.commit()
    conn.close()


def update_attendance(user_id):
    conn = get_connection()
    cursor = conn.cursor()
    today = datetime.now().strftime("%Y-%m-%d")
    cursor.execute("UPDATE users SET last_attendance = ? WHERE id = ?", (today, user_id))
    conn.commit()
    conn.close()


def create_attendance_log(user_id, captured_hash, image_blob):
    conn = get_connection()
    cursor = conn.cursor()
    marked_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cursor.execute(
        """
        INSERT INTO attendance_logs (user_id, captured_hash, image_blob, marked_at)
        VALUES (?, ?, ?, ?)
        """,
        (user_id, captured_hash, image_blob, marked_at),
    )
    conn.commit()
    conn.close()


def get_attendance_log_by_user_and_hash(user_id, captured_hash):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT user_id, captured_hash, marked_at
        FROM attendance_logs
        WHERE user_id = ? AND captured_hash = ?
        ORDER BY marked_at DESC
        LIMIT 1
        """,
        (user_id, captured_hash),
    )
    row = cursor.fetchone()
    conn.close()
    return row


def get_recent_attendance_logs(limit=100):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT user_id, captured_hash, marked_at
        FROM attendance_logs
        ORDER BY marked_at DESC
        LIMIT ?
        """,
        (limit,),
    )
    rows = cursor.fetchall()
    conn.close()
    return rows


def get_all_attendance_logs():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, user_id, captured_hash, marked_at
        FROM attendance_logs
        ORDER BY marked_at DESC, id DESC
        """
    )
    rows = cursor.fetchall()
    conn.close()
    return rows


def get_dashboard_counts():
    conn = get_connection()
    cursor = conn.cursor()
    today = datetime.now().strftime("%Y-%m-%d")
    cursor.execute("SELECT COUNT(*) AS count FROM users")
    total_students = cursor.fetchone()["count"]
    cursor.execute("SELECT COUNT(*) AS count FROM users WHERE last_attendance = ?", (today,))
    present_today = cursor.fetchone()["count"]
    conn.close()
    return {"total_students": total_students, "present_today": present_today}
