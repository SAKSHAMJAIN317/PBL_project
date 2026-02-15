import React, { useEffect, useRef, useState } from 'react';

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
const apiUrl = (path) => `${API_BASE}${path}`;

function WebcamCapture({ onCapture, setCameraError, hasPhoto }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [streaming, setStreaming] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  const startCamera = async () => {
    if (streaming) {
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      const video = videoRef.current;
      setCameraReady(false);
      video.srcObject = stream;
      video.onloadedmetadata = () => {
        video.play().catch(() => {});
        setCameraReady(true);
      };
      setStreaming(true);
      setCameraError('');
    } catch (_err) {
      setCameraError('Camera access denied. Please allow camera permission.');
    }
  };

  const capture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!streaming || !video) {
      setCameraError('Start camera first and wait for live preview.');
      return;
    }

    const width = video.videoWidth || video.clientWidth || 720;
    const height = video.videoHeight || video.clientHeight || 540;
    if (width <= 0 || height <= 0) {
      setCameraError('Camera frame not ready yet. Try again in a second.');
      return;
    }
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCapture(blob);
          setCameraError('');
          return;
        }

        try {
          const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
          fetch(dataUrl)
            .then((res) => res.blob())
            .then((fallbackBlob) => {
              if (!fallbackBlob || fallbackBlob.size === 0) {
                setCameraError('Failed to capture image.');
                return;
              }
              onCapture(fallbackBlob);
              setCameraError('');
            })
            .catch(() => setCameraError('Failed to capture image.'));
        } catch (_err) {
          setCameraError('Failed to capture image.');
        }
      },
      'image/jpeg',
      0.95
    );
  };

  return (
    <div style={{ margin: '20px 0' }}>
      <video ref={videoRef} autoPlay playsInline muted style={{ width: 320, height: 240, borderRadius: 8, border: '1px solid #ccc' }} />
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <div>
        <button type="button" onClick={startCamera} style={{ marginRight: 10 }}>Start Camera</button>
        <button type="button" onClick={capture} disabled={!streaming}>{hasPhoto ? 'Retake Photo' : 'Capture Photo'}</button>
      </div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState('attendance');
  const [userId, setUserId] = useState('');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [cameraError, setCameraError] = useState('');

  const handlePhoto = blob => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(blob);
    setPhotoPreviewUrl(nextUrl);
    setPhoto(blob);
    setMessage('Photo captured successfully.');
  };

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const handleSubmit = async () => {
    if (!userId || !photo) {
      setMessage('Enter User ID and capture photo');
      return;
    }

    const formData = new FormData();
    formData.append('image', photo, 'live-capture.jpg');
    formData.append('user_id', userId);

    const endpoint = page === 'register' ? '/register' : '/attendance';

    try {
      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        body: formData
      });

      const data = await res.json().catch(() => ({}));
      setMessage(data.status || data.error || 'Request completed');
      if (res.ok) {
        if (photoPreviewUrl) {
          URL.revokeObjectURL(photoPreviewUrl);
        }
        setPhotoPreviewUrl('');
        setPhoto(null);
      }
    } catch (_err) {
      setMessage('Unable to connect to backend. Ensure Flask is running on http://127.0.0.1:5000');
    }
  };

  return (
    <div style={{ padding: 40, maxWidth: 500, margin: 'auto', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ color: '#2d3a4a', marginBottom: 30 }}>LMS Attendance System</h1>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}>
        <button onClick={() => { setPage('attendance'); setMessage(''); setPhoto(null); if (photoPreviewUrl) { URL.revokeObjectURL(photoPreviewUrl); } setPhotoPreviewUrl(''); }} style={{ marginRight: 10, background: page==='attendance'?'#2d3a4a':'#eee', color: page==='attendance'?'#fff':'#333', padding: '10px 20px', borderRadius: 6 }}>Attendance</button>
        <button onClick={() => { setPage('register'); setMessage(''); setPhoto(null); if (photoPreviewUrl) { URL.revokeObjectURL(photoPreviewUrl); } setPhotoPreviewUrl(''); }} style={{ background: page==='register'?'#2d3a4a':'#eee', color: page==='register'?'#fff':'#333', padding: '10px 20px', borderRadius: 6 }}>Registration</button>
      </div>
      <div className="container" style={{ background: '#fff', padding: 30, borderRadius: 10, boxShadow: '0 2px 8px #eee' }}>
        <input
          type="text"
          placeholder="Enter User ID"
          value={userId}
          onChange={e => setUserId(e.target.value)}
          style={{ width: '100%', padding: 10, marginBottom: 20, borderRadius: 6, border: '1px solid #ccc' }}
        />
        <WebcamCapture onCapture={handlePhoto} setCameraError={setCameraError} hasPhoto={Boolean(photo)} />
        {photoPreviewUrl ? (
          <img
            src={photoPreviewUrl}
            alt="Captured preview"
            style={{ width: 160, height: 120, objectFit: 'cover', borderRadius: 6, border: '1px solid #ccc', marginTop: 8 }}
          />
        ) : null}
        {cameraError ? <p style={{ color: '#c62828', marginTop: 6 }}>{cameraError}</p> : null}
        <button
          style={{ width: '100%', padding: 12, background: '#2d3a4a', color: '#fff', borderRadius: 6, fontSize: 16, marginTop: 10 }}
          onClick={handleSubmit}
        >
          {page === 'attendance' ? 'Mark Attendance' : 'Register'}
        </button>
        <p style={{ marginTop: 20, color: '#2d3a4a', fontWeight: 500 }}>{message}</p>
      </div>
    </div>
  );
}
