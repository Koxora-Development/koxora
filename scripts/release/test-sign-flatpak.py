#!/usr/bin/env python3
"""Exercise the actual signing path with ephemeral keys and a harmless test binary."""

import base64
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

TOOLS = Path(__file__).resolve().parent
REF = "app/app.koxora.studio/x86_64/stable"


def run(*args, data=b""):
    return subprocess.run(args, input=data, capture_output=True, check=True, timeout=180).stdout


def fixture(work):
    request = work / "request"
    request.mkdir()
    bundle = request / "studio-input.bundle"
    subprocess.run(["bash", TOOLS / "build-flatpak.sh", "/usr/bin/true", bundle], check=True)
    opt = "--repo=" + str(work / "repo")
    run("ostree", "init", "--mode=archive-z2", opt)
    run("flatpak", "build-import-bundle", work / "repo", bundle)
    version = json.loads((TOOLS.parents[1] / "package.json").read_text())["version"]
    manifest = request / "candidate.json"
    manifest.write_text(json.dumps({
        "schemaVersion": 2, "version": version, "profile": "linux-with-tests",
        "candidateTag": f"candidate-{version}-123-1", "releaseTag": f"v{version}",
        "sourceCommit": "1" * 40, "releaseId": 123,
        "flatpakInput": {"commit": run("ostree", "rev-parse", opt, REF).decode().strip(),
                         "sha256": sha256(bundle.read_bytes()).hexdigest()},
    }))
    return request, sha256(manifest.read_bytes()).hexdigest(), version


def exercise(work, ring):
    request, expected, version = fixture(work)
    password = secrets.token_hex(24)
    gpg = ["gpg", "--homedir", ring, "--batch", "--pinentry-mode", "loopback", "--passphrase-fd", "0"]

    def key(*args):
        return run(*gpg, *args, data=password.encode() + b"\n")

    key("--quick-gen-key", "Flatpak test <test@example.invalid>", "rsa2048", "cert", "1d")
    primary = next(row.split(":")[9] for row in key("--with-colons", "--list-secret-keys").decode().splitlines()
                   if row.startswith("fpr:"))
    key("--quick-add-key", primary, "rsa2048", "sign", "1d")
    subkey = [row.split(":")[9] for row in key("--with-colons", "--list-secret-keys").decode().splitlines()
              if row.startswith("fpr:")][-1]
    sub = base64.b64encode(key("--export-secret-subkeys", subkey + "!")).decode()
    master = base64.b64encode(key("--export-secret-keys", primary)).decode()
    env = {"RELEASE_FLATPAK_GPG_FINGERPRINT": primary, "RELEASE_FLATPAK_SIGNING_SUBKEY": subkey,
           "FLATPAK_SIGNING_SUBKEY_B64": sub, "FLATPAK_SIGNING_PASSPHRASE": password}
    output = work / "signed"
    command = [sys.executable, "-IB", TOOLS / "sign-flatpak.py", request, "--expect", expected]
    run(*command)

    def check(success=False, **changes):
        result = subprocess.run([*command, "--output", output], capture_output=True, timeout=120,
                                env={**os.environ, **env, **changes})
        logs = result.stdout + result.stderr
        assert all(value.encode() not in logs for value in [primary, subkey, password, sub, master])
        assert (result.returncode == 0) == success and output.exists() == success, logs.decode()

    check(FLATPAK_SIGNING_SUBKEY_B64=master)
    check(RELEASE_FLATPAK_SIGNING_SUBKEY="A" * 40)
    check(RELEASE_FLATPAK_GPG_FINGERPRINT="B" * 40)
    check(FLATPAK_SIGNING_PASSPHRASE="wrong")
    check(FLATPAK_SIGNING_SUBKEY_B64="")
    extra = request / "unexpected"
    extra.touch()
    check()
    extra.unlink()
    check(success=True)
    name = f"Koxora_{version}_x86_64.flatpak"
    assert {f.name for f in output.iterdir()} == {
        name, name + ".asc", name + ".gpg", "repository.tar", "approval.txt", "approval.txt.asc"}
    receipt = (output / "approval.txt").read_text().splitlines()
    assert receipt == [f"{expected}  candidate.json"] + [
        f"{sha256((output / f).read_bytes()).hexdigest()}  {f}"
        for f in (name, name + ".gpg", name + ".asc", "repository.tar")]
    assert b"secret" not in key("--list-packets", output / (name + ".gpg"))
    print("Flatpak signing, receipt, public outputs and failure cases passed.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work, tempfile.TemporaryDirectory(dir="/dev/shm") as home:
        try:
            exercise(Path(work), Path(home))
        finally:
            run("gpgconf", "--homedir", home, "--kill", "gpg-agent")
