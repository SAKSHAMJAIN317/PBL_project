const API_BASE = '' // same origin; configure proxy when developing

export async function ping() {
  const res = await fetch('/ping')
  return res.ok ? res.json() : { error: 'network' }
}

export async function uploadFile(file) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/upload', { method: 'POST', body: fd })
  return res.ok ? res.json() : { error: 'upload failed' }
}
