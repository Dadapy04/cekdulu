#!/usr/bin/env python3
"""Deploy helper for the CheckFirst AI Worker (`cekdulu-ai`, kept separate
from the `rugradar-proxy` Worker so redeploying one never breaks the other).

Two ways to authenticate, never a token in this file:
  1. the stored custom.cloudflare credential, when this machine has the
     connector helper (the dynamic-credential surrogate), or
  2. CLOUDFLARE_API_TOKEN in the environment, for any other checkout.

Usage:
  deploy-cekdulu-ai.py deploy <acct_id>    -- PUT worker script cekdulu-ai
  deploy-cekdulu-ai.py get-script <acct_id> -- GET worker script metadata

  CLOUDFLARE_API_TOKEN=... deploy-cekdulu-ai.py deploy <acct_id>
"""
import hashlib
import json
import os
import sys
import urllib.request
import uuid
from pathlib import Path

# The connector helper lives in a tool folder that only one machine has, so the
# import is optional: without it the deploy reads the token from the
# environment instead. The path can be overridden with an env var.
HELPER_DIR = os.environ.get(
    "DYNAMIC_CREDENTIALS_DIR", "/opt/muse/skills/custom-connector-setup/bin"
)
try:
    sys.path.insert(0, HELPER_DIR)
    from dynamic_credentials import add_surrogate_to_request, read_json_response

    SURROGATE = True
except Exception:  # no helper on this machine — the env var is used instead
    SURROGATE = False
    try:
        sys.path.remove(HELPER_DIR)
    except ValueError:
        pass

API = "https://api.cloudflare.com/client/v4"
ALLOWED = ["api.cloudflare.com"]
SCRIPT_NAME = "cekdulu-ai"
# The Worker source sits next to this script, so the helper runs from any
# checkout instead of one hard-coded machine path.
WORKER_SRC = Path(__file__).with_name("cekdulu-ai.js")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def authorize(req):
    """Attach the credential. Nothing is ever written to a file, and no token
    is ever printed: a missing credential stops the run before any request."""
    if SURROGATE:
        add_surrogate_to_request(req, "custom.cloudflare", allowed_hosts=ALLOWED)
        return
    token = (os.environ.get("CLOUDFLARE_API_TOKEN") or "").strip()
    if token == "":
        print(
            "no credential: set CLOUDFLARE_API_TOKEN, or point "
            "DYNAMIC_CREDENTIALS_DIR at the connector helper's bin folder"
        )
        sys.exit(2)
    req.add_header("Authorization", "Bearer " + token)


def parse_json(resp):
    if SURROGATE:
        return read_json_response(resp)
    try:
        return json.load(resp)
    except Exception:
        return {}


def call(method, path, body=None, content_type=None):
    url = API + path
    data = None
    headers = {}
    if body is not None:
        if isinstance(body, (dict, list)):
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        elif isinstance(body, bytes):
            data = body
            if content_type:
                headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    authorize(req)
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as resp:
            return resp.status, parse_json(resp)
    except urllib.error.HTTPError as e:
        try:
            payload = json.loads(e.read().decode())
        except Exception:
            payload = {"raw": "unreadable"}
        return e.code, payload


def cmd_deploy(acct_id):
    if not WORKER_SRC.exists():
        print(f"worker source not found: {WORKER_SRC}")
        sys.exit(2)
    src = WORKER_SRC.read_bytes()
    boundary = "----cekdulu-ai-" + uuid.uuid4().hex
    meta = json.dumps({
        "main_module": "worker.js",
        # Workers AI binding. (The 1042 seen on first deploy was NOT the
        # binding — it was the workers.dev route being disabled by default
        # for API-created workers; fixed via the /subdomain endpoint.)
        "bindings": [{"type": "ai", "name": "AI"}],
    }).encode()
    parts = []
    parts.append(b"--" + boundary.encode() + b"\r\n")
    parts.append(b'Content-Disposition: form-data; name="metadata"\r\n')
    parts.append(b"Content-Type: application/json\r\n\r\n")
    parts.append(meta + b"\r\n")
    parts.append(b"--" + boundary.encode() + b"\r\n")
    parts.append(b'Content-Disposition: form-data; name="worker.js"; filename="worker.js"\r\n')
    parts.append(b"Content-Type: application/javascript+module\r\n\r\n")
    parts.append(src + b"\r\n")
    parts.append(b"--" + boundary.encode() + b"--\r\n")
    body = b"".join(parts)
    status, payload = call(
        "PUT",
        f"/accounts/{acct_id}/workers/scripts/{SCRIPT_NAME}",
        body=body,
        content_type=f"multipart/form-data; boundary={boundary}",
    )
    result = payload.get("result", {}) if isinstance(payload, dict) else {}
    print(json.dumps({
        "http": status, "success": payload.get("success"),
        "script_id": result.get("id"),
        "etag": result.get("etag"),
        "errors": payload.get("errors", []) if isinstance(payload, dict) else [],
        "messages": payload.get("messages", []) if isinstance(payload, dict) else [],
    }, indent=1))


def cmd_get_script(acct_id):
    url = API + f"/accounts/{acct_id}/workers/scripts/{SCRIPT_NAME}"
    req = urllib.request.Request(url, method="GET")
    authorize(req)
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as resp:
        body = resp.read()
    if not WORKER_SRC.exists():
        print(f"worker source not found: {WORKER_SRC}")
        sys.exit(2)
    local = WORKER_SRC.read_bytes()
    print(json.dumps({
        "http": resp.status,
        "remote_sha256": hashlib.sha256(body).hexdigest()[:16],
        "local_sha256": hashlib.sha256(local).hexdigest()[:16],
        "match": body == local,
        "remote_bytes": len(body),
    }, indent=1))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "deploy":
        cmd_deploy(sys.argv[2])
    elif cmd == "get-script":
        cmd_get_script(sys.argv[2])
    else:
        print(__doc__)
        sys.exit(2)
