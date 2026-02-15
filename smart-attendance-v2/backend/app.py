import os
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
from datetime import datetime
from openpyxl import Workbook
from database import (
    init_db,
    get_user,
    get_all_users,
    get_all_attendance_logs,
    create_user,
    update_attendance,
    create_attendance_log,
    get_dashboard_counts,
    get_attendance_log_by_user_and_hash,
    get_recent_attendance_logs,
)
from utils import read_image_bytes, generate_perceptual_hash, hash_distance, count_faces

app = Flask(__name__)
CORS(app)

SIMILARITY_THRESHOLD = 5
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
EXPORT_DIR = os.path.join(BASE_DIR, "exports")

init_db()


def _write_excel_snapshot(file_path):
    workbook = Workbook()
    users_sheet = workbook.active
    users_sheet.title = "Users"
    users_sheet.append(["Registration ID", "Registered At", "Last Attendance", "Image Hash"])
    for row in get_all_users():
        users_sheet.append(
            [
                row["id"],
                row["registered_at"],
                row["last_attendance"],
                row["image_hash"],
            ]
        )

    logs_sheet = workbook.create_sheet("Attendance Logs")
    logs_sheet.append(["Log ID", "Registration ID", "Captured Hash", "Marked At"])
    for row in get_all_attendance_logs():
        logs_sheet.append(
            [
                row["id"],
                row["user_id"],
                row["captured_hash"],
                row["marked_at"],
            ]
        )

    workbook.save(file_path)


def _validate_payload():
    user_id = (request.form.get("user_id") or "").strip()
    image_file = request.files.get("image")
    if not user_id or not image_file:
        return None, None, (jsonify({"error": "Missing user_id or live image"}), 400)

    try:
        image_bytes = read_image_bytes(image_file)
        face_count = count_faces(image_bytes)
        if face_count == 0:
            return (
                None,
                None,
                (jsonify({"error": "No face detected. Keep exactly one face in frame."}), 400),
            )
        if face_count > 1:
            return (
                None,
                None,
                (
                    jsonify(
                        {
                            "error": (
                                f"Multiple faces detected ({face_count}). "
                                "Only one face should be visible."
                            )
                        }
                    ),
                    400,
                ),
            )
        image_hash = generate_perceptual_hash(image_bytes)
    except Exception:
        return None, None, (jsonify({"error": "Invalid image data"}), 400)

    return user_id, (image_bytes, image_hash), None


def _find_duplicate_user(image_hash, exclude_user_id=None):
    users = get_all_users()
    best_match = None
    best_distance = None

    for row in users:
        other_id = row["id"]
        other_hash = row["image_hash"]
        if not other_hash:
            continue
        if exclude_user_id and other_id == exclude_user_id:
            continue
        distance = hash_distance(other_hash, image_hash)
        if best_distance is None or distance < best_distance:
            best_distance = distance
            best_match = other_id

    if best_match is not None and best_distance is not None and best_distance <= SIMILARITY_THRESHOLD:
        return {"user_id": best_match, "distance": best_distance}
    return None


@app.route("/register", methods=["POST"])
def register():
    user_id, image_data, error_response = _validate_payload()
    if error_response:
        return error_response

    image_bytes, image_hash = image_data
    existing_user = get_user(user_id)
    if existing_user:
        if existing_user["image_hash"] == image_hash:
            return (
                jsonify(
                    {
                        "error": (
                            "This registration ID already exists with the same image. "
                            "Use attendance instead of registering again."
                        )
                    }
                ),
                409,
            )
        return jsonify({"error": "Registration ID already exists with a different image"}), 409

    duplicate_user = _find_duplicate_user(image_hash, exclude_user_id=user_id)
    if duplicate_user:
        return (
            jsonify(
                {
                    "error": (
                        f"Face already registered under ID {duplicate_user['user_id']}. "
                        "Use the correct registration ID."
                    ),
                    "similarity": duplicate_user["distance"],
                }
            ),
            409,
        )

    create_user(user_id, image_hash, image_bytes)
    os.makedirs(EXPORT_DIR, exist_ok=True)
    _write_excel_snapshot(os.path.join(EXPORT_DIR, "latest_attendance.xlsx"))
    return jsonify({"status": "Student registered successfully"})


@app.route("/attendance", methods=["POST"])
def attendance():
    user_id, image_data, error_response = _validate_payload()
    if error_response:
        return error_response

    image_bytes, image_hash = image_data
    user = get_user(user_id)
    if not user:
        return jsonify({"error": "Registration ID not found. Register first."}), 404

    today = datetime.now().strftime("%Y-%m-%d")
    if user["last_attendance"] == today:
        return jsonify({"error": "Attendance already marked for today"}), 409

    match_distance = hash_distance(user["image_hash"], image_hash)
    if match_distance > SIMILARITY_THRESHOLD:
        return (
            jsonify(
                {
                    "error": "Live face does not match this registration ID",
                    "similarity": match_distance,
                }
            ),
            403,
        )

    duplicate_self_capture = get_attendance_log_by_user_and_hash(user_id, image_hash)
    if duplicate_self_capture:
        return (
            jsonify(
                {
                    "error": (
                        "Same image already used earlier for this registration ID. "
                        f"Previous usage at {duplicate_self_capture['marked_at']}."
                    )
                }
            ),
            409,
        )

    duplicate_user = _find_duplicate_user(image_hash, exclude_user_id=user_id)
    if duplicate_user:
        return (
            jsonify(
                {
                    "error": (
                        f"Live face is closer to ID {duplicate_user['user_id']}. "
                        "Attendance blocked for wrong ID."
                    ),
                    "similarity": duplicate_user["distance"],
                }
            ),
            403,
        )

    update_attendance(user_id)
    create_attendance_log(user_id, image_hash, image_bytes)
    os.makedirs(EXPORT_DIR, exist_ok=True)
    _write_excel_snapshot(os.path.join(EXPORT_DIR, "latest_attendance.xlsx"))
    return jsonify({"status": "Attendance marked successfully"})


@app.route("/dashboard", methods=["GET"])
def dashboard():
    counts = get_dashboard_counts()
    students = [
        {
            "user_id": row["id"],
            "registered_at": row["registered_at"],
            "last_attendance": row["last_attendance"],
        }
        for row in get_all_users()
    ]
    return jsonify({"counts": counts, "students": students})


@app.route("/records", methods=["GET"])
def records():
    users = [
        {
            "user_id": row["id"],
            "registered_at": row["registered_at"],
            "last_attendance": row["last_attendance"],
        }
        for row in get_all_users()
    ]
    logs = [
        {
            "user_id": row["user_id"],
            "captured_hash": row["captured_hash"],
            "marked_at": row["marked_at"],
        }
        for row in get_recent_attendance_logs(limit=200)
    ]
    return jsonify({"users": users, "attendance_logs": logs})


@app.route("/export/excel", methods=["GET"])
def export_excel():
    os.makedirs(EXPORT_DIR, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    file_name = f"attendance_export_{timestamp}.xlsx"
    file_path = os.path.join(EXPORT_DIR, file_name)
    _write_excel_snapshot(file_path)
    _write_excel_snapshot(os.path.join(EXPORT_DIR, "latest_attendance.xlsx"))
    return send_file(file_path, as_attachment=True, download_name=file_name)


@app.route("/upload", methods=["POST"])
def upload_legacy():
    # Backward-compatible route: defaults to attendance flow.
    return attendance()


@app.route("/ping", methods=["GET"])
def ping():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(debug=True)
