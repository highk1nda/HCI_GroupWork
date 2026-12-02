"""Local bridge: the 3D editor (browser) -> `claude -p` (Claude Code, your own login).

A web page can't start programs, so this tiny server sits in between:

    editor (localhost:5173) --POST /ai {scene, text}--> bridge.py (127.0.0.1:8787)
                                                         runs: claude -p ... --output-format json
    editor <------------------- {reply, actions} ------------

Personal and local only: it uses YOUR Claude Code login and plan limits. Never deploy it
or share it with other people. Python standard library only.

Run (from this folder):   python bridge.py
Options (environment):    BRIDGE_PORT=8787  BRIDGE_MODEL=haiku  CLAUDE_PATH=C:\\path\\to\\claude.exe
                          BRIDGE_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("BRIDGE_PORT", "8787"))
MODEL = os.environ.get("BRIDGE_MODEL", "haiku")  # default; the editor's AI switch can pick another
MODELS = ("haiku", "sonnet", "opus")  # the only models a page may ask for
ORIGINS = set(
    o.strip()
    for o in os.environ.get("BRIDGE_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
)
TIMEOUT_S = 90
MAX_BODY = 64 * 1024  # bytes; a scene snapshot + one sentence is far smaller

SCHEMA = (HERE / "schema.json").read_text(encoding="utf-8")
json.loads(SCHEMA)  # fail early on a broken schema file
PROMPT_FILE = str(HERE / "editor_prompt.txt")
# Claude runs in an EMPTY folder, so no project files or CLAUDE.md get loaded into it.
EMPTY_DIR = tempfile.mkdtemp(prefix="demo3d-bridge-")


def find_claude():
    """The command that starts Claude Code, as a list (e.g. ["C:/.../claude.exe"]), or None."""
    path = os.environ.get("CLAUDE_PATH") or shutil.which("claude")
    if not path:
        for guess in (Path.home() / ".local" / "bin" / "claude.exe", Path.home() / ".local" / "bin" / "claude"):
            if guess.exists():
                path = str(guess)
                break
    if not path:
        return None
    # npm installs a claude.cmd wrapper on Windows. Running .cmd files mangles JSON arguments,
    # so start the real script with node instead.
    if path.lower().endswith((".cmd", ".bat")):
        cli = Path(path).parent / "node_modules" / "@anthropic-ai" / "claude-code" / "cli.js"
        node = shutil.which("node")
        if cli.exists() and node:
            return [node, str(cli)]
    return [path]


CLAUDE = find_claude()


def ask_claude(scene, text, model=None):
    """One sentence -> {reply, actions}. The prompt goes in on stdin (never through a shell)."""
    model = model if model in MODELS else MODEL
    cmd = CLAUDE + [
        "-p",
        "--output-format", "json",
        "--json-schema", SCHEMA,
        "--system-prompt-file", PROMPT_FILE,
        "--model", model,
        "--tools", "",
        "--disallowedTools", "mcp__*",
        "--strict-mcp-config",
        "--no-session-persistence",
    ]
    prompt = f"{scene}\n\nCommand: {text}"
    out = subprocess.run(
        cmd, input=prompt, capture_output=True, text=True, encoding="utf-8",
        timeout=TIMEOUT_S, cwd=EMPTY_DIR,
    )
    try:
        data = json.loads(out.stdout or "{}")
    except json.JSONDecodeError:
        raise RuntimeError((out.stderr or out.stdout or "no output").strip()[:300])
    if data.get("is_error") or out.returncode != 0:
        raise RuntimeError(str(data.get("result") or out.stderr or f"claude exited with {out.returncode}").strip()[:300])
    answer = data.get("structured_output")
    if not isinstance(answer, dict):
        # no structured output: maybe the JSON is in the plain text result
        try:
            answer = json.loads(data.get("result") or "")
        except (TypeError, json.JSONDecodeError):
            raise RuntimeError("Claude's answer had no JSON in it.")
    return {"reply": str(answer.get("reply", "")), "actions": answer.get("actions") or []}


class Handler(BaseHTTPRequestHandler):
    def _allowed(self):
        origin = self.headers.get("Origin")
        return origin is None or origin in ORIGINS  # no Origin = curl / a local script

    def _send(self, code, body):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(code)
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        if not self._allowed():
            return self._send(403, {"error": "origin not allowed"})
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin"))
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if not self._allowed():
            return self._send(403, {"error": "origin not allowed"})
        if self.path != "/health":
            return self._send(404, {"error": "not found"})
        self._send(200, {"ok": True, "claude": CLAUDE is not None, "model": MODEL, "models": list(MODELS)})

    def do_POST(self):
        if not self._allowed():
            return self._send(403, {"error": "origin not allowed"})
        if self.path != "/ai":
            return self._send(404, {"error": "not found"})
        if CLAUDE is None:
            return self._send(503, {"error": "claude command not found. Install Claude Code or set CLAUDE_PATH."})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._send(413, {"error": "request too large"})
        try:
            req = json.loads(self.rfile.read(length))
            scene, text = str(req["scene"]), str(req["text"]).strip()
            model = req.get("model")
        except (ValueError, KeyError, TypeError):
            return self._send(400, {"error": "expected JSON {scene, text}"})
        if not text:
            return self._send(400, {"error": "empty command"})

        start = time.time()
        try:
            answer = ask_claude(scene, text, model)
        except subprocess.TimeoutExpired:
            log(text, start, "timeout")
            return self._send(504, {"error": f"no answer within {TIMEOUT_S} s"})
        except Exception as err:  # noqa: BLE001 - every failure becomes a message in the chat
            log(text, start, f"error: {err}")
            return self._send(502, {"error": str(err)})
        log(text, start, f"{len(answer['actions'])} action(s) [{model if model in MODELS else MODEL}]")
        self._send(200, answer)

    def log_message(self, fmt, *args):  # quieter than the default access log
        pass


def log(text, start, result):
    print(f"[{time.strftime('%H:%M:%S')}] {time.time() - start:5.1f}s  {text!r} -> {result}", flush=True)


if __name__ == "__main__":
    if CLAUDE is None:
        print("WARNING: can't find the claude command. Install Claude Code, or set CLAUDE_PATH.", file=sys.stderr)
    else:
        print(f"Using Claude Code: {' '.join(CLAUDE)}  (model: {MODEL})")
    print(f"Bridge on http://127.0.0.1:{PORT}  (allowed pages: {', '.join(sorted(ORIGINS))})")
    print("Personal and local only: uses YOUR Claude Code login. Ctrl+C to stop.")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
