"""고사 시간표·배치 도우미 로컬 서버

- 브라우저가 예전 파일을 캐시해서 새 기능이 보이지 않는 문제를 막기 위해
  모든 응답에 '캐시하지 말 것' 헤더를 붙여 이 폴더를 제공한다.
- 작업 파일 저장: 이 프로그램 폴더 안(예: 고사프로그램데이터\\2학년 자동저장)에 JSON 파일을 쓴다.
  같은 주소의 앱만 쓸 수 있도록 'X-Exam-Token' 머리글이 있는 요청만 받는다
  (다른 사이트는 이 머리글을 붙여 보낼 수 없음). JSON 파일만, 이 폴더 안에만 쓴다.

실행: python serve.py   (기본 포트 8765, 다른 포트: python serve.py 9000)
"""
import functools
import http.server
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
TOKEN = "local"
DATA_DIR = "고사프로그램데이터"


def safe_path(rel):
    """프로그램 폴더 안의 .json 경로만 허용 (그 밖이면 None)"""
    rel = str(rel or "").replace("\\", "/").strip("/")
    if not rel or ".." in rel.split("/") or ":" in rel:
        return None
    full = os.path.abspath(os.path.join(ROOT, *rel.split("/")))
    if not full.startswith(ROOT + os.sep):
        return None
    return full


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        super().end_headers()

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _ok_token(self):
        return self.headers.get("X-Exam-Token") == TOKEN

    def _host_ok(self):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]").lower()
        return host in ("localhost", "127.0.0.1", "::1")

    def list_directory(self, path):
        # 폴더 목록은 보여 주지 않음 (작업 파일 이름 노출 방지)
        self.send_error(404)
        return None

    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"ok": False})
        from urllib.parse import unquote
        rel = unquote(self.path.split("?")[0]).lstrip("/").replace("\\", "/")
        if rel.lower().endswith(".json") or rel.split("/")[0] == DATA_DIR or rel.startswith("."):
            return self._json(403, {"ok": False})  # 작업 파일(.json)·숨김 폴더는 주소로 읽을 수 없음 (앱의 /api 로만)
        if self.path.split("?")[0] == "/api/ping":
            if not self._ok_token():
                return self._json(403, {"ok": False})
            return self._json(200, {"ok": True, "dir": ROOT, "writable": os.access(ROOT, os.W_OK)})
        return super().do_GET()

    def do_POST(self):
        if not self._host_ok() or not self.path.startswith("/api/") or not self._ok_token():
            return self._json(403, {"ok": False})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            req = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except Exception:
            return self._json(400, {"ok": False})
        full = safe_path(req.get("path"))
        if not full:
            return self._json(400, {"ok": False, "error": "path"})
        op = self.path.split("?")[0]
        try:
            if op == "/api/file":
                if not full.lower().endswith(".json"):
                    return self._json(400, {"ok": False, "error": "json only"})
                os.makedirs(os.path.dirname(full), exist_ok=True)
                with open(full, "w", encoding="utf-8") as f:
                    f.write(str(req.get("data") or ""))
                return self._json(200, {"ok": True})
            if op == "/api/list":
                names = sorted(x for x in os.listdir(full) if x.lower().endswith(".json")) if os.path.isdir(full) else []
                return self._json(200, {"ok": True, "names": names})
            if op == "/api/remove":
                if full.lower().endswith(".json") and os.path.isfile(full):
                    os.remove(full)
                return self._json(200, {"ok": True})
        except OSError as e:
            return self._json(500, {"ok": False, "error": str(e)})
        return self._json(404, {"ok": False})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"고사 시간표·배치 도우미: http://localhost:{port}  (종료: Ctrl+C)")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
