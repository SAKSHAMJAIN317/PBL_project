from io import BytesIO

import cv2
import imagehash
import numpy as np
from PIL import Image

FACE_CASCADE = cv2.CascadeClassifier(
    cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
)


def read_image_bytes(image_file):
    raw_bytes = image_file.read()
    if not raw_bytes:
        raise ValueError("Empty image file")
    return raw_bytes


def generate_perceptual_hash(image_bytes):
    image = Image.open(BytesIO(image_bytes))
    image = image.convert("RGB")
    return str(imagehash.phash(image))


def hash_distance(hash_a, hash_b):
    return imagehash.hex_to_hash(hash_a) - imagehash.hex_to_hash(hash_b)


def count_faces(image_bytes):
    frame = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(frame, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Unable to decode image")

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    faces = FACE_CASCADE.detectMultiScale(
        gray,
        scaleFactor=1.1,
        minNeighbors=5,
        minSize=(60, 60),
    )
    return len(faces)


def capture_frame_from_camera(camera_index=0):
    cap = cv2.VideoCapture(camera_index)
    ok, frame = cap.read()
    cap.release()
    if not ok or frame is None:
        raise RuntimeError("OpenCV camera capture failed")
    ok, encoded = cv2.imencode(".jpg", frame)
    if not ok:
        raise RuntimeError("OpenCV frame encoding failed")
    return encoded.tobytes()
