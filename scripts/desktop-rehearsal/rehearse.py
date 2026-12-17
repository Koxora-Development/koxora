"""Build and exercise two signed Koxora versions on one disposable test host."""

import argparse
from collections import Counter
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import tempfile
from threading import Condition, Thread
from urllib.parse import quote

from rehearsal_host import run_installed


ROOT = Path(__file__).resolve().parents[2]
STUDIO = ROOT / "apps/studio-desktop"
CLI = STUDIO / "node_modules/@tauri-apps/cli/tauri.js"
WEB = ROOT / "apps/studio-web"
VERSION_A = "0.1.1"
VERSION_B = "0.1.2"
PLATFORMS = {
    "linux": ("x86_64-unknown-linux-gnu", "deb,appimage", "linux-x86_64-appimage"),
    "windows": ("x86_64-pc-windows-msvc", "nsis", "windows-x86_64-nsis"),
    "windows-msi": ("x86_64-pc-windows-msvc", "msi", "windows-x86_64-msi"),
    "macos": ("universal-apple-darwin", "app,dmg", None),
}


def prepare_frontend(scratch, origin):
    dist = scratch / "dist"
    subprocess.run(
        ["node", ROOT / "node_modules/vite/bin/vite.js", "build", "--outDir", dist],
        cwd=WEB,
        env={**os.environ, "KOXORA_DESKTOP": "1"},
        check=True,
    )
    driver = Path(__file__).with_name("drive-update.js").read_text(encoding="utf-8")
    for token, value in {
        "REHEARSAL_ORIGIN": origin,
        "REHEARSAL_VERSION_A": VERSION_A,
        "REHEARSAL_VERSION_B": VERSION_B,
    }.items():
        literal = json.dumps(token)
        if driver.count(literal) != 1:
            raise ValueError(f"Expected a single {token} marker in the staged browser driver")
        driver = driver.replace(literal, json.dumps(value))
    (dist / "drive-update.js").write_text(driver, encoding="utf-8")
    index = dist / "index.html"
    html = index.read_text(encoding="utf-8")
    if html.count("</head>") != 1:
        raise ValueError("The staged Vite page is missing its head element")
    index.write_text(
        html.replace("</head>", '<script type="module" src="./drive-update.js"></script></head>'),
        encoding="utf-8",
    )
    return dist


def prepare_certificates(scratch):
    ca = scratch / "ca.cer"
    ca_config = scratch / "ca.cnf"
    ca_config.write_text(
        "[req]\nprompt=no\ndistinguished_name=subject\nx509_extensions=ca\n"
        "[subject]\nCN=Koxora Desktop Rehearsal CA\n"
        "[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n",
        encoding="utf-8",
    )
    extensions = scratch / "server.ext"
    extensions.write_text(
        "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
        "extendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n",
        encoding="utf-8",
    )
    commands = [
        ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-sha256",
         "-config", ca_config, "-keyout", "ca.key", "-out", ca],
        ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=127.0.0.1",
         "-keyout", "server.key", "-out", "server.csr"],
        ["x509", "-req", "-in", "server.csr", "-CA", ca, "-CAkey", "ca.key", "-CAcreateserial",
         "-days", "1", "-sha256", "-extfile", extensions, "-out", "server.pem"],
    ]
    for command in commands:
        subprocess.run(["openssl", *command], cwd=scratch, check=True, capture_output=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(scratch / "server.pem", scratch / "server.key")
    return ca, context


def copy_bundle(bundle_root, pattern, destination):
    paths = list(bundle_root.glob(pattern))
    if len(paths) != 1:
        raise RuntimeError(f"Expected a single {pattern} in {bundle_root}, found {len(paths)}")
    return Path(shutil.copy2(paths[0], destination))


def build_versions(scratch, platform, origin):
    target, bundles, _ = PLATFORMS[platform]
    dist = prepare_frontend(scratch, origin)
    key = scratch / "updater.key"
    subprocess.run(
        ["node", CLI, "signer", "generate", "--ci", "--password", "", "--write-keys", key],
        cwd=STUDIO,
        check=True,
        stdout=subprocess.DEVNULL,
    )
    public_key = key.with_suffix(".key.pub").read_text(encoding="utf-8").strip()
    config = json.loads((STUDIO / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    csp = config["app"]["security"]["csp"].replace("connect-src ", f"connect-src {origin} ", 1)
    target_root = scratch / "target"
    bundle_root = target_root / target / "release/bundle"
    env = {
        **os.environ,
        "CARGO_TARGET_DIR": str(target_root),
        "NO_STRIP": "true",
        "TAURI_SIGNING_PRIVATE_KEY": str(key),
        "TAURI_SIGNING_PRIVATE_KEY_PASSWORD": "",
    }
    for version in (VERSION_A, VERSION_B):
        destination = scratch / version
        destination.mkdir()
        overlay = {
            "version": version,
            "app": {"security": {"csp": csp}},
            # Tauri can parse a Windows drive-qualified string as a URL. A list embeds the assets.
            "build": {"beforeBuildCommand": None, "frontendDist": [dist.as_posix()]},
            "bundle": {"createUpdaterArtifacts": True},
            "plugins": {
                "updater": {"pubkey": public_key, "endpoints": [f"{origin}/latest.json"]},
            },
        }
        if platform == "macos":
            overlay["bundle"]["macOS"] = {"signingIdentity": "-"}
        elif platform == "windows-msi":
            # The Windows Installer relaunch may not inherit the original WebView2 environment.
            overlay["app"]["windows"] = [
                {
                    **window,
                    "additionalBrowserArgs": (
                        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,LocalNetworkAccessChecks"
                    ),
                }
                for window in config["app"]["windows"]
            ]
        overlay_path = destination / "tauri-rehearsal.json"
        overlay_path.write_text(json.dumps(overlay), encoding="utf-8")
        if bundle_root.exists():
            shutil.rmtree(bundle_root)
        subprocess.run(
            ["node", CLI, "build", "--config", overlay_path, "--target", target,
             "--bundles", bundles, "--ci", "--", "--locked"],
            cwd=STUDIO,
            env=env,
            check=True,
        )
        if platform == "macos":
            installer = copy_bundle(bundle_root, "dmg/*.dmg", destination)
            payload = copy_bundle(bundle_root, "macos/*.app.tar.gz", destination)
        elif platform == "linux":
            installer = payload = copy_bundle(bundle_root, "appimage/*.AppImage", destination)
            copy_bundle(bundle_root, "deb/*.deb", destination)
        elif platform == "windows-msi":
            installer = payload = copy_bundle(bundle_root, "msi/*.msi", destination)
        else:
            installer = payload = copy_bundle(bundle_root, "nsis/*.exe", destination)
        signature = Path(f"{payload}.sig")
        copy_bundle(bundle_root, f"*/{signature.name}", destination)
        yield installer, payload, signature


class RehearsalHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass

    def respond(self, status, data=b"", content_type="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.server.observe_request("OPTIONS", self.path)
        self.respond(204)

    def do_GET(self):
        server = self.server
        server.observe_request("GET", self.path)
        phase = server.phase
        if self.path == "/phase":
            self.respond(200, phase.encode())
        elif self.path == "/latest.json":
            if phase == "cold":
                server.cold_checks += 1
                self.respond(204)
            else:
                self.respond(200, server.manifest, "application/json")
        elif self.path == server.package_path and phase in ("corrupt", "valid"):
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(server.payload.stat().st_size))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with server.payload.open("rb") as payload:
                if phase == "corrupt":
                    self.wfile.write(bytes([payload.read(1)[0] ^ 1]))
                shutil.copyfileobj(payload, self.wfile)
            with server.condition:
                server.downloads[phase] += 1
        else:
            self.respond(404)

    def do_POST(self):
        self.server.observe_request("POST", self.path)
        if self.path != "/evidence":
            self.respond(404)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                raise ValueError("Invalid evidence length")
            event = json.loads(self.rfile.read(size))
            self.server.record(event)
        except (ValueError, KeyError, TypeError) as error:
            self.respond(400, str(error).encode())
            return
        self.respond(204)


class RehearsalServer(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(("127.0.0.1", 0), RehearsalHandler)
        self.origin = f"https://127.0.0.1:{self.server_port}"
        self.condition = Condition()
        self.phase = "cold"
        self.cold_checks = 0
        self.downloads = {"corrupt": 0, "valid": 0}
        self.events = []
        self.requests = Counter()
        self.package_path = ""

    def stage(self, platform, payload, signature, context):
        target = PLATFORMS[platform][2]
        targets = [target] if target else ["darwin-x86_64-app", "darwin-aarch64-app"]
        self.package_path = f"/packages/{quote(payload.name)}"
        package = {
            "signature": signature.read_text(encoding="utf-8").strip(),
            "url": f"{self.origin}{self.package_path}",
        }
        self.manifest = json.dumps({"version": VERSION_B, "platforms": dict.fromkeys(targets, package)}).encode()
        self.payload = payload
        # Each request thread completes its handshake independently of speculative WebView connections.
        self.socket = context.wrap_socket(self.socket, server_side=True, do_handshake_on_connect=False)

    def observe_request(self, method, path):
        if path in ("/phase", "/latest.json", "/evidence", self.package_path):
            with self.condition:
                self.requests[f"{method} {path}"] += 1

    def handle_error(self, request, address):
        error = sys.exception()
        if isinstance(error, ssl.SSLError):
            print(f"Rehearsal HTTPS connection failed: {error.reason}", flush=True)
        else:
            super().handle_error(request, address)

    def record(self, data):
        event, version = data["event"], data["version"]
        with self.condition:
            expected = ("no-update", "bad-signature", "before-install", "updated")
            if event != "failed":
                if len(self.events) >= len(expected) or event != expected[len(self.events)]:
                    raise ValueError(f"Unexpected rehearsal event: {event}")
                if version != (VERSION_B if event == "updated" else VERSION_A):
                    raise ValueError(f"Unexpected app version for {event}: {version}")
                if event == "no-update" and self.cold_checks:
                    self.phase = "corrupt"
                elif event == "bad-signature" and self.downloads["corrupt"]:
                    self.phase = "valid"
                elif event == "updated" and not self.downloads["valid"]:
                    raise ValueError("The app changed version without downloading a valid payload")
                elif event in ("no-update", "bad-signature"):
                    raise ValueError(f"No updater HTTP request for {event}")
            self.events.append(data)
            print(f"Desktop updater evidence: {json.dumps(data, ensure_ascii=True)}", flush=True)
            self.condition.notify_all()

    def wait_for_result(self):
        with self.condition:
            complete = self.condition.wait_for(
                lambda: self.events and self.events[-1]["event"] in ("updated", "failed"),
                timeout=420,
            )
            if not complete or self.events[-1]["event"] != "updated":
                raise RuntimeError(f"Desktop updater rehearsal failed: {self.events}. HTTP requests: {dict(self.requests)}")


@contextmanager
def serve(server):
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield
    finally:
        server.shutdown()
        worker.join()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=PLATFORMS)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="koxora-desktop-rehearsal-") as temporary:
        scratch = Path(temporary)
        ca, context = prepare_certificates(scratch)
        with RehearsalServer() as server:
            (old_installer, _, _), (_, new_payload, signature) = build_versions(
                scratch, args.platform, server.origin,
            )
            server.stage(args.platform, new_payload, signature, context)
            apt_result = None
            if args.platform == "linux":
                deb_a, = (scratch / VERSION_A).glob("*.deb")
                deb_b, = (scratch / VERSION_B).glob("*.deb")
                apt_result = subprocess.run(["bash", Path(__file__).with_name("test-apt.sh"), deb_a, deb_b])
            installed = scratch / "installed"
            installed.mkdir()
            try:
                with serve(server), run_installed(args.platform, old_installer, ca, installed):
                    server.wait_for_result()
            except Exception:
                for name in ("native.log", "msi-install.log"):
                    log = installed / name
                    if log.is_file():
                        with log.open("rb") as output:
                            output.seek(max(0, log.stat().st_size - 12000))
                            print(f"{name} tail:", output.read().decode(errors="replace"), flush=True)
                raise
            if apt_result is not None:
                apt_result.check_returncode()


if __name__ == "__main__":
    main()
