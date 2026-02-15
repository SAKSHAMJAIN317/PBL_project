import { useEffect, useRef, useState } from "react";

const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");
const API_PREFIX = API_BASE ? API_BASE : "";

function buildApiUrl(path) {
  return `${API_PREFIX}${path}`;
}

async function safeGetJson(res) {
  try {
    return await res.json();
  } catch (_err) {
    return {};
  }
}

function CameraCapture({ onCapture, hasPhoto }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState("");

  const startCamera = async () => {
    setError("");
    if (cameraOn) {
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Camera is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 540 } }
      });
      setCameraReady(false);
      const video = videoRef.current;
      video.srcObject = stream;
      video.onloadedmetadata = () => {
        video.play().catch(() => {});
        setCameraReady(true);
      };
      setCameraOn(true);
    } catch (_err) {
      setError("Camera access denied. Please allow camera permission.");
    }
  };

  const stopCamera = () => {
    if (!videoRef.current || !videoRef.current.srcObject) {
      return;
    }
    const stream = videoRef.current.srcObject;
    stream.getTracks().forEach((track) => track.stop());
    videoRef.current.srcObject = null;
    setCameraOn(false);
    setCameraReady(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const capturePhoto = () => {
    if (!cameraOn || !videoRef.current) {
      setError("Start camera first and wait for live preview.");
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const width = video.videoWidth || video.clientWidth || 720;
    const height = video.videoHeight || video.clientHeight || 540;
    if (width <= 0 || height <= 0) {
      setError("Camera frame not ready yet. Try again in a second.");
      return;
    }
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").drawImage(video, 0, 0);

    if (!canvas.toBlob) {
      setError("Image capture is not supported in this browser.");
      return;
    }

    canvas.toBlob(
      (blob) => {
        if (blob) {
          setError("");
          onCapture(blob);
          return;
        }

        // Safari may occasionally return null from toBlob; use data URL fallback.
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
          fetch(dataUrl)
            .then((res) => res.blob())
            .then((fallbackBlob) => {
              if (!fallbackBlob || fallbackBlob.size === 0) {
                setError("Failed to capture image.");
                return;
              }
              setError("");
              onCapture(fallbackBlob);
            })
            .catch(() => setError("Failed to capture image."));
        } catch (_err) {
          setError("Failed to capture image.");
        }
      },
      "image/jpeg",
      0.95
    );
  };

  return (
    <div className="camera-panel">
      <video className="camera-feed" ref={videoRef} autoPlay playsInline muted />
      <canvas ref={canvasRef} className="hidden-canvas" />
      <div className="camera-actions">
        <button type="button" onClick={startCamera}>Start Live Camera</button>
        <button type="button" onClick={capturePhoto} disabled={!cameraOn}>{hasPhoto ? "Retake Live Photo" : "Capture Live Photo"}</button>
        <button type="button" onClick={stopCamera}>Stop Camera</button>
      </div>
      {error ? <p className="helper error">{error}</p> : <p className="helper">{cameraReady ? "Camera ready. Capture live photo now." : "Only live camera capture is allowed."}</p>}
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState("attendance");
  const [userId, setUserId] = useState("");
  const [photoBlob, setPhotoBlob] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState({ total_students: 0, present_today: 0 });
  const [students, setStudents] = useState([]);

  const resetEntry = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoPreviewUrl("");
    setPhotoBlob(null);
    setMessage("");
    setIsError(false);
  };

  const loadDashboard = async () => {
    try {
      const res = await fetch(buildApiUrl("/dashboard"));
      if (!res.ok) {
        return;
      }
      const data = await safeGetJson(res);
      setCounts(data.counts || { total_students: 0, present_today: 0 });
      setStudents(data.students || []);
    } catch (_err) {
      // Keep UI functional even if dashboard call fails.
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleCapture = (blob) => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(blob);
    setPhotoPreviewUrl(nextUrl);
    setPhotoBlob(blob);
    setMessage("Photo captured successfully.");
    setIsError(false);
  };

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const submit = async () => {
    if (!userId.trim()) {
      setMessage("Enter registration ID.");
      setIsError(true);
      return;
    }
    if (!photoBlob) {
      setMessage("Capture live photo first.");
      setIsError(true);
      return;
    }

    setBusy(true);
    setMessage("");

    const formData = new FormData();
    formData.append("user_id", userId.trim());
    formData.append("image", photoBlob, "live-capture.jpg");

    const endpoint = activeTab === "register" ? "register" : "attendance";
    try {
      const res = await fetch(buildApiUrl(`/${endpoint}`), {
        method: "POST",
        body: formData
      });
      const data = await safeGetJson(res);
      const responseText = data.status || data.error || "Request completed.";
      setMessage(responseText);
      setIsError(!res.ok);
      if (res.ok) {
        if (photoPreviewUrl) {
          URL.revokeObjectURL(photoPreviewUrl);
        }
        setPhotoPreviewUrl("");
        setPhotoBlob(null);
        await loadDashboard();
      }
    } catch (_err) {
      setMessage("Unable to connect to backend. Ensure Flask is running on http://127.0.0.1:5000");
      setIsError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>LMS Attendance System</h1>
        <p>Live camera attendance and registration with duplicate-face protection</p>
      </header>

      <section className="metrics">
        <article>
          <h2>Total Registered</h2>
          <p>{counts.total_students}</p>
        </article>
        <article>
          <h2>Present Today</h2>
          <p>{counts.present_today}</p>
        </article>
      </section>

      <section className="workspace">
        <div className="tabs">
          <button
            type="button"
            className={activeTab === "attendance" ? "active" : ""}
            onClick={() => {
              setActiveTab("attendance");
              resetEntry();
            }}
          >
            Attendance Capture
          </button>
          <button
            type="button"
            className={activeTab === "register" ? "active" : ""}
            onClick={() => {
              setActiveTab("register");
              resetEntry();
            }}
          >
            Registration Studio
          </button>
        </div>

        <div className="panel">
          <label htmlFor="user-id">
            Registration ID
            <input
              id="user-id"
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="Example: CSE2026A017"
            />
          </label>
          <CameraCapture onCapture={handleCapture} hasPhoto={Boolean(photoBlob)} />
          {photoPreviewUrl ? (
            <img
              src={photoPreviewUrl}
              alt="Captured preview"
              style={{ width: 180, height: 130, objectFit: "cover", borderRadius: 6, border: "1px solid #ccc", marginTop: 8 }}
            />
          ) : null}
          <button type="button" className="submit-btn" onClick={submit} disabled={busy}>
            {busy ? "Please wait..." : activeTab === "register" ? "Register Student" : "Mark Attendance"}
          </button>
          {message ? <p className={`status ${isError ? "error" : "success"}`}>{message}</p> : null}
        </div>

        <aside className="students">
          <h2>Student Registry</h2>
          {students.length === 0 ? <p className="helper">No students registered yet.</p> : null}
          <ul>
            {students.map((student) => (
              <li key={student.user_id}>
                <span>{student.user_id}</span>
                <small>Last attendance: {student.last_attendance || "Not marked"}</small>
              </li>
            ))}
          </ul>
        </aside>
      </section>
    </div>
  );
}
