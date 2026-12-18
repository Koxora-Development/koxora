#!/usr/bin/env python3
"""Sign the reviewed Studio Flatpak in an isolated keyring. Never execute the input."""

import argparse
import base64
import gzip
import io
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import xml.etree.ElementTree as ET

APP = "app.koxora.studio"
REF = f"app/{APP}/x86_64/stable"
BUNDLE = "studio-input.bundle"
ORIGIN = "https://studio.koxora.app/api/flatpak/repo/"
ARCHIVE = "repository.tar"
STREAMS = ("appstream/x86_64", "appstream2/x86_64")
ICON = f"icons/flatpak/64x64/{APP}.png"
OBJECT = re.compile(r"objects/[a-f0-9]{2}/[a-f0-9]{62}\.(?:filez|dirtree|dirmeta|commit|commitmeta)")
TAG = re.compile(r"candidate-((?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,4}))-([1-9]\d*)-[1-9]\d*", re.ASCII)
DIGEST = re.compile(r"[0-9a-f]{64}")
PRIMARY = re.compile(r"[0-9A-F]{40}")
LIMIT = 512 * 1024 * 1024
METADATA = f"""[Application]
name={APP}
runtime=org.gnome.Platform/x86_64/50
sdk=org.gnome.Sdk/x86_64/50
command=koxora-desktop

[Context]
shared=ipc;
sockets=x11;wayland;fallback-x11;
devices=dri;

[Environment]
GTK_USE_PORTAL=1
""".encode()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    h = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def regular(path, limit=LIMIT):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit, "Unexpected input file or size")


def run(*args, home=None, data=None):
    # Never pass the runner environment to child processes.
    env = {k: os.environ[k] for k in ("PATH", "HOME") if k in os.environ}
    env["LC_ALL"] = "C"
    if home is not None:
        env["GNUPGHOME"] = str(home)
    result = subprocess.run(args, env=env, input=data, stdin=subprocess.DEVNULL if data is None else None,
                            capture_output=True, timeout=300)
    if result.returncode:
        # Never include arguments, key identities or tool diagnostics in logs.
        raise ValueError(f"{args[0]} failed during {args[1]} (exit {result.returncode})")
    return result.stdout


def gpg(home, *args):
    return run("gpg", "--no-options", "--batch", "--homedir", home, *args, home=home)


def identity(home, primary):
    require(PRIMARY.fullmatch(primary), "Supply the independently confirmed primary fingerprint")
    info = home.stat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700,
            "The dedicated keyring must be owned by this user with mode 0700")
    records = gpg(home, "--with-colons", "--with-keygrip", "--list-secret-keys")
    keys = []
    for line in records.decode().splitlines():
        fields = line.split(":")
        if fields[0] in ("sec", "ssb"):
            keys.append({"type": fields[0], "validity": fields[1], "caps": fields[11],
                         "material": fields[14]})
        if fields[0] == "fpr" and keys:
            keys[-1].setdefault("id", fields[9])
        if fields[0] == "grp" and keys:
            keys[-1].setdefault("grip", fields[9])
    require(len([k for k in keys if k["type"] == "sec"]) == 1 and
            keys[0]["id"] == primary and keys[0]["material"] == "#" and
            keys[0]["validity"] not in ("r", "e", "d", "i") and "D" not in keys[0]["caps"],
            "Keep the primary offline and use a dedicated signing subkey ring")
    usable = [k for k in keys if k["type"] == "ssb" and k["material"] != "#"]
    require(len(usable) == 1 and usable[0]["material"] and "s" in usable[0]["caps"] and
            "D" not in usable[0]["caps"] and usable[0]["validity"] not in ("r", "e", "d", "i") and
            PRIMARY.fullmatch(usable[0]["id"]) and usable[0]["id"] != primary,
            "Expected one usable signing subkey")
    require(usable[0]["material"] == "+" and PRIMARY.fullmatch(usable[0]["grip"]), "Missing keygrip")
    return usable[0]["id"], usable[0]["grip"]


def reviewed(directory, expected):
    require(DIGEST.fullmatch(expected), "Supply the reviewed SHA-256 of candidate.json")
    path = directory / "candidate.json"
    regular(path, 1024 * 1024)
    data = path.read_bytes()
    require(sha256(data).hexdigest() == expected, "Candidate digest mismatch")
    manifest = json.loads(data)
    match = TAG.fullmatch(manifest["candidateTag"])
    require(match and manifest["schemaVersion"] == 2 and manifest["version"] == match[1] and
            manifest["releaseTag"] == "v" + match[1] and
            re.fullmatch(r"[a-f0-9]{40}", manifest["sourceCommit"]) and
            manifest["profile"] in ("linux", "linux-with-tests", "full") and
            type(manifest["releaseId"]) is int and manifest["releaseId"] > 0,
            "Unexpected Studio candidate")
    info = manifest["flatpakInput"]
    require(set(info) == {"sha256", "commit"} and all(DIGEST.fullmatch(v) for v in info.values()),
            "Invalid input binding")
    return manifest


def inspect(repo, manifest):
    def tree(cmd, *args):
        return run("ostree", cmd, "--repo=" + str(repo), *args)
    require(tree("refs").decode().splitlines() == [REF], "Unexpected application, architecture or branch")
    tree("fsck")
    require(tree("rev-parse", REF).decode().strip() == manifest["flatpakInput"]["commit"],
            "Unexpected OSTree commit")
    require(tree("cat", REF, "/metadata") == METADATA, "Unexpected runtime or sandbox permissions")
    files = set()
    for line in tree("ls", "-R", REF).decode().splitlines():
        mode, uid, gid, _, path = line.split(maxsplit=4)
        require(uid == gid == "0", "Unexpected owner")
        if mode == "d00755":
            continue
        require(mode == ("-00755" if path == "/files/bin/koxora-desktop" else "-00644"),
                "Unexpected file type or permissions")
        files.add(path)
    shared = [f"applications/{APP}.desktop", f"metainfo/{APP}.metainfo.xml",
              f"mime/packages/{APP}.xml", f"icons/hicolor/512x512/apps/{APP}.png",
              f"icons/hicolor/scalable/mimetypes/{APP}.project.svg"]
    allowed = {f"/{prefix}/share/{item}" for item in shared for prefix in ("files", "export")}
    allowed.update({"/metadata", "/files/bin/koxora-desktop", f"/files/share/licenses/{APP}/LICENSE"})
    info = "/files/share/app-info/"
    catalog = info + f"xmls/{APP}.xml.gz"
    allowed.update({catalog, info + ICON})
    require(files == allowed, "Unexpected application payload")
    for item in shared:
        require(tree("cat", REF, "/files/share/" + item) == tree("cat", REF, "/export/share/" + item),
                "Inconsistent exported application files")
    xml = ET.fromstring(tree("cat", REF, f"/files/share/metainfo/{APP}.metainfo.xml"))
    releases = xml.findall("releases/release")
    require(xml.findtext("id") == APP and xml.findtext("name") == "Koxora Studio" and
            len(releases) == 1 and releases[0].get("version") == manifest["version"] and
            releases[0].get("type") == "stable", "Wrong Studio version or application identity")
    # The software center must describe the very same application and release.
    with gzip.GzipFile(fileobj=io.BytesIO(tree("cat", REF, catalog))) as compressed:
        data = compressed.read(131073)
    require(len(data) <= 131072, "Oversized AppStream data")
    components = ET.fromstring(data)
    require(components.tag == "components" and len(components) == 1, "Unexpected AppStream catalog")
    icon = components[0].find("icon")
    require(icon is not None and icon.text == APP + ".png" and
            icon.attrib == {"type": "cached", "width": "64", "height": "64"},
            "Invalid AppStream icon")
    components[0].remove(icon)
    for doc in (xml, components[0]):
        ET.indent(doc)
        doc.tail = None
    require(ET.tostring(components[0]) == ET.tostring(xml), "AppStream release differs from Studio")
    desktop = tree("cat", REF, f"/files/share/applications/{APP}.desktop")
    require([line for line in desktop.splitlines() if line.startswith(b"Exec=")] == [b"Exec=koxora-desktop %F"],
            "Unexpected application launcher")


def import_bundle(repo, bundle, manifest):
    run("ostree", "init", "--mode=archive-z2", "--repo=" + str(repo))
    run("flatpak", "build-import-bundle", repo, bundle)
    inspect(repo, manifest)


def check_request(request, expected, workspace):
    require({p.name for p in request.iterdir()} == {"candidate.json", BUNDLE}, "Unexpected input files")
    manifest = reviewed(request, expected)
    regular(request / BUNDLE)
    # Only import our checked copy, never reopen the source after hashing.
    copy = workspace / BUNDLE
    shutil.copyfile(request / BUNDLE, copy)
    require(digest(copy) == manifest["flatpakInput"]["sha256"], "Runtime input digest mismatch")
    repo = workspace / "input"
    import_bundle(repo, copy, manifest)
    require(not list((repo / "objects").rglob("*.commitmeta")), "Expected an unsigned input")
    return manifest


def verify_signature(home, cert, data, subkey, primary):
    result = run("gpgv", "--homedir", home, "--status-fd", "1", "--keyring", cert,
                 str(data) + ".asc", data, home=home).decode()
    statuses = [line.split() for line in result.splitlines() if line.startswith("[GNUPG:] ")]
    valid = [s for s in statuses if s[1] == "VALIDSIG"]
    require(len(valid) == 1 and valid[0][2] == subkey and valid[0][-1] == primary and
            not any(s[1] in ("EXPKEYSIG", "EXPSIG", "REVKEYSIG", "BADSIG", "ERRSIG") for s in statuses),
            "Wrong or invalid detached signature")


def repository(repo, manifest, home, subkey, cert, work, archive):
    # A single signed summary avoids any dependency on historical summary deltas.
    # AppStream is generated only after the bundle's exact payload was verified.
    run("flatpak", "build-update-repo", "--title=Koxora Studio", "--default-branch=stable",
        "--homepage=https://koxora.app/", "--no-summary-index", "--gpg-sign=" + subkey,
        "--gpg-homedir=" + str(home), "--gpg-import=" + str(cert), repo, home=home)
    opt = "--repo=" + str(repo)
    refs = (REF, *STREAMS)
    require(set(run("ostree", "refs", opt).decode().splitlines()) == set(refs),
            "Unexpected update branches")
    run("ostree", "fsck", opt)
    stream = ET.fromstring(run("ostree", "cat", opt, STREAMS[1], "/appstream.xml"))
    require(len(stream) == 1 and stream[0].findtext("id") == APP and
            stream[0].findtext("bundle") == REF and
            stream[0].find("releases/release") is not None and
            stream[0].find("releases/release").get("version") == manifest["version"],
            "Incomplete AppStream catalog")
    require(run("ostree", "cat", opt, STREAMS[1], f"/icons/64x64/{APP}.png") ==
            run("ostree", "cat", opt, REF, "/files/share/app-info/" + ICON),
            "Wrong AppStream icon")

    # Verify both the signed summary and each branch in a fresh local client.
    client = "--repo=" + str(work / "client")
    run("ostree", "init", "--mode=archive-z2", client)
    run("ostree", "remote", "add", client, "--gpg-import=" + str(cert),
        "--set=gpg-verify=true", "--set=gpg-verify-summary=true", "studio", repo.as_uri())
    run("ostree", "remote", "summary", client, "studio")
    run("ostree", "pull", client, "--disable-static-deltas", "studio", *refs)
    run("ostree", "fsck", client)
    require(run("ostree", "rev-parse", client, "studio:" + REF).decode().strip() ==
            manifest["flatpakInput"]["commit"], "Remote and bundle differ")

    # Never archive the OSTree work directory, config, locks or transient files.
    names = ["summary", "summary.sig", *("refs/heads/" + ref for ref in refs)]
    for obj in sorted((repo / "objects").glob("*/*")):
        name = obj.relative_to(repo).as_posix()
        require(OBJECT.fullmatch(name), "Unexpected repository object")
        names.append(name)
    with tarfile.open(archive, "x", format=tarfile.USTAR_FORMAT) as tar:
        for name in names:
            path = repo / name
            regular(path)
            item = tarfile.TarInfo(name)
            item.size = path.stat().st_size
            with path.open("rb") as data:
                tar.addfile(item, data)
    regular(archive, LIMIT + 64 * 1024 * 1024)


def unlock(home, primary, subkey, encoded, password):
    require(PRIMARY.fullmatch(subkey) and PRIMARY.fullmatch(primary) and primary != subkey,
            "Check both Flatpak environment variables")
    require(encoded and password and b"\n" not in password and b"\r" not in password,
            "Check the Flatpak environment secrets")
    (home / "gpg-agent.conf").write_text("allow-preset-passphrase\nno-allow-external-cache\n")
    secret = home / "import.gpg"
    secret.write_bytes(base64.b64decode(encoded, validate=True))
    run("gpg", "--no-options", "--homedir", home, "--batch", "--pinentry-mode", "loopback",
        "--passphrase-fd", "0", "--import", secret, home=home, data=password + b"\n")
    secret.unlink()
    actual, grip = identity(home, primary)
    require(subkey == actual, "The configured signing subkey does not match the keyring")
    # KEYINFO protection "P" means the imported key is passphrase protected.
    state = run("gpg-connect-agent", "--homedir", home, "KEYINFO " + grip, "/bye", home=home)
    record = state.splitlines()[0].split()
    require(record[:3] == [b"S", b"KEYINFO", grip.encode()] and record[7] == b"P",
            "The signing subkey must be passphrase protected")
    libexec = Path(run("gpgconf", "--list-dirs", "libexecdir").decode().strip())
    run(libexec / "gpg-preset-passphrase", "--preset", grip, home=home, data=password + b"\n")


def sign(request, expected, output, home, primary, subkey, encoded, password):
    require(not output.exists(), "Use a new destination")
    require(not (output == home or home in output.parents or home in request.parents or request == home or
                 request in home.parents or request in output.parents or request == output),
            "Keep release data outside the keyring")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        work = Path(tmp)
        stage = work / "handoff"
        stage.mkdir()
        manifest = check_request(request, expected, work)
        # No signing agent is contacted until all input checks have passed.
        unlock(home, primary, subkey, encoded, password)
        bundle = stage / f"Koxora_{manifest['version']}_x86_64.flatpak"
        cert = Path(str(bundle) + ".gpg")
        cert.write_bytes(gpg(home, "--export-options", "export-minimal,no-export-attributes",
                             "--export", primary))
        regular(cert, 1024 * 1024)
        repo = work / "input"
        run("flatpak", "build-sign", "--arch=x86_64", "--gpg-homedir=" + str(home),
            "--gpg-sign=" + subkey, repo, APP, "stable", home=home)
        inspect(repo, manifest)
        run("flatpak", "build-bundle", "--arch=x86_64",
            "--repo-url=" + ORIGIN,
            "--gpg-keys=" + str(cert), repo, bundle, APP, "stable")
        # Authenticate the OSTree commit from a fresh import of the final download.
        source = work / "source"
        import_bundle(source, bundle, manifest)
        trusted = work / "trusted"
        opt = "--repo=" + str(trusted)
        run("ostree", "init", "--mode=archive-z2", opt)
        run("ostree", "remote", "add", opt, "--gpg-import=" + str(cert), "studio", source.as_uri())
        run("ostree", "pull-local", opt, "--remote=studio", "--gpg-verify", source, REF)
        require(run("ostree", "rev-parse", opt, "studio:" + REF).decode().strip() ==
                manifest["flatpakInput"]["commit"], "Signed content changed")
        verify = work / "verify"
        verify.mkdir(mode=0o700)

        def detach(data):
            gpg(home, "--armor", "--local-user", subkey + "!", "--detach-sign", data)
            verify_signature(verify, cert, data, subkey, primary)

        detach(bundle)
        signature = Path(str(bundle) + ".asc")
        archive = stage / ARCHIVE
        repository(repo, manifest, home, subkey, cert, work, archive)
        receipt = stage / "approval.txt"
        receipt.write_text(f"{expected}  candidate.json\n" + "".join(
            f"{digest(f)}  {f.name}\n" for f in (bundle, cert, signature, archive)), encoding="ascii")
        detach(receipt)
        # Publish only the signed payload, public certificate and receipt.
        require(set(stage.iterdir()) == {bundle, cert, signature, archive, receipt, stage / "approval.txt.asc"},
                "Unexpected output files")
        stage.rename(output)
    print("Verified the signed commit, bundle, update repository and receipt.")


def main():
    os.umask(0o077)
    encoded = os.environ.pop("FLATPAK_SIGNING_SUBKEY_B64", "")
    password = os.environ.pop("FLATPAK_SIGNING_PASSPHRASE", "").encode()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("--expect", required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    request = args.request.resolve()
    if args.output is None:
        with tempfile.TemporaryDirectory() as work:
            manifest = check_request(request, args.expect, Path(work))
        print("Verified", manifest["releaseTag"], manifest["sourceCommit"], REF, manifest["flatpakInput"]["commit"])
        return
    with tempfile.TemporaryDirectory(dir="/dev/shm") as directory:
        home = Path(directory)
        try:
            sign(request, args.expect, args.output.resolve(), home,
                 os.environ["RELEASE_FLATPAK_GPG_FINGERPRINT"],
                 os.environ["RELEASE_FLATPAK_SIGNING_SUBKEY"], encoded, password)
        finally:
            run("gpgconf", "--homedir", home, "--kill", "gpg-agent", home=home)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Never log subprocess diagnostics, decoded bytes or key identifiers.
        message = str(error) if type(error) is ValueError else type(error).__name__
        sys.exit(f"Flatpak operation stopped. {message}")
