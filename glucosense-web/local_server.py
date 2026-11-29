"""Local preview server for GlucoSense (zero extra dependencies beyond stdlib + ML libs).
Serves public/ static files and /api/health, /api/predict on http://localhost:8000.
"""

from __future__ import annotations

import json
import mimetypes
import sys
import types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT / "public"
sys.path.insert(0, str(ROOT))

# Lightweight shims if fastapi/pydantic aren't installed locally
try:
    import fastapi  # noqa: F401
    import pydantic  # noqa: F401
except ImportError:
    fa = types.ModuleType("fastapi")

    class _FastAPI:
        def __init__(self, **kw):
            pass

        def add_middleware(self, *a, **kw):
            pass

        def get(self, p):
            return lambda fn: fn

        def post(self, p):
            return lambda fn: fn

    class _HTTPException(Exception):
        def __init__(self, status_code=500, detail=""):
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

    fa.FastAPI = _FastAPI
    fa.HTTPException = _HTTPException
    sys.modules["fastapi"] = fa
    cors = types.ModuleType("fastapi.middleware.cors")
    cors.CORSMiddleware = object
    sys.modules["fastapi.middleware.cors"] = cors

    pyd = types.ModuleType("pydantic")

    class _BaseModel:
        def __init__(self, **kw):
            for k, v in kw.items():
                setattr(self, k, v)

        def model_dump(self):
            return dict(self.__dict__)

    pyd.BaseModel = _BaseModel
    pyd.Field = lambda default=None, **kw: default
    sys.modules["pydantic"] = pyd

from api.predict import PredictRequest, get_history, health, load_artifact, predict, seed_history  # noqa: E402


class GlucoSenseHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            self._send_json(200, health())
            return
        if path == "/api/history":
            self._send_json(200, get_history())
            return

        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        file_path = (PUBLIC_DIR / rel).resolve()
        if not str(file_path).startswith(str(PUBLIC_DIR.resolve())) or not file_path.is_file():
            file_path = PUBLIC_DIR / "index.html"

        ctype, _ = mimetypes.guess_type(str(file_path))
        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8" if (ctype or "").startswith("text/") or ctype == "application/javascript" else (ctype or "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path not in ("/api/predict", "/api/history/seed"):
            self._send_json(404, {"detail": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8")
            payload = json.loads(raw)
            if path == "/api/history/seed":
                self._send_json(200, seed_history(payload))
                return
            req = PredictRequest(**payload)
            result = predict(req)
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(500, {"detail": str(exc)})


if __name__ == "__main__":
    load_artifact()
    server = ThreadingHTTPServer(("127.0.0.1", 8000), GlucoSenseHandler)
    print("GlucoSense running at http://localhost:8000", flush=True)
    server.serve_forever()
