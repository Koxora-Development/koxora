"""Stage a signed APT repository for Koxora amd64 DEBs in a new directory."""

import argparse
from datetime import datetime, timezone
from email.utils import format_datetime
import gzip
from hashlib import sha256
from pathlib import Path
import re
import shutil
import subprocess


def stage_package(package: Path, pool: Path) -> None:
    if package.suffix != ".deb" or not package.is_file():
        raise ValueError(f"Expected a DEB file: {package}")

    pending = pool / ".input.deb"
    shutil.copyfile(package, pending)
    control = subprocess.check_output(
        ["dpkg-deb", "--field", pending, "Package", "Architecture", "Version"],
        text=True,
    )
    fields = dict(line.split(": ", 1) for line in control.splitlines())
    if fields.get("Package") != "koxora" or fields.get("Architecture") != "amd64":
        raise ValueError(f"Expected Package=koxora and Architecture=amd64: {package}")

    version = fields.get("Version", "")
    subprocess.run(["dpkg", "--validate-version", version], check=True)
    # Debian archive filenames omit the epoch, even when the version includes it.
    filename_version = version.split(":", 1)[-1]
    destination = pool / f"koxora_{filename_version}_amd64.deb"
    if destination.exists():
        raise ValueError(f"Duplicate Debian package filename: {destination.name}")
    pending.rename(destination)


def write_indexes(repository: Path) -> Path:
    distribution = repository / "dists/stable"
    index = distribution / "main/binary-amd64/Packages"
    index.parent.mkdir(parents=True)
    packages = subprocess.check_output(
        ["dpkg-scanpackages", "--multiversion", "--hash", "sha256", "pool"],
        cwd=repository,
    )
    compressed = index.with_suffix(".gz")
    index.write_bytes(packages)
    compressed.write_bytes(gzip.compress(packages, mtime=0))
    by_hash = index.parent / "by-hash/SHA256"
    by_hash.mkdir(parents=True)

    date = format_datetime(datetime.now(timezone.utc), usegmt=True)
    metadata = [
        "Origin: Koxora",
        "Label: Koxora",
        "Suite: stable",
        "Codename: stable",
        f"Date: {date}",
        "Architectures: amd64",
        "Components: main",
        "Acquire-By-Hash: yes",
        "SHA256:",
    ]
    for path in (index, compressed):
        content = path.read_bytes()
        digest = sha256(content).hexdigest()
        (by_hash / digest).write_bytes(content)
        filename = path.relative_to(distribution).as_posix()
        metadata.append(f" {digest} {len(content)} {filename}")

    release = distribution / "Release"
    release.write_text("\n".join(metadata) + "\n", encoding="utf-8")
    return release


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="New repository directory")
    parser.add_argument("--signing-key", required=True, help="Full fingerprint of an existing GPG signing key")
    parser.add_argument("--gpg-home", type=Path, help="Optional existing GPG home directory")
    parser.add_argument("packages", type=Path, nargs="+", help="Koxora amd64 DEB files")
    args = parser.parse_args()
    if not re.fullmatch(r"(?:[0-9A-Fa-f]{40}|[0-9A-Fa-f]{64})", args.signing_key):
        parser.error("--signing-key requires a full GPG fingerprint")

    gpg = ["gpg", "--batch"]
    if args.gpg_home is not None:
        gpg.extend(["--homedir", args.gpg_home])

    try:
        args.output.mkdir()
    except OSError as error:
        raise SystemExit(f"Cannot create repository: {error}") from error

    try:
        pool = args.output / "pool/main/k/koxora"
        pool.mkdir(parents=True)
        for package in args.packages:
            stage_package(package, pool)
        release = write_indexes(args.output)
        subprocess.run(
            [
                *gpg, "--local-user", args.signing_key, "--digest-algo", "SHA256",
                "--output", release.with_name("InRelease"), "--clearsign", release,
            ],
            check=True,
        )
        public_key = subprocess.check_output([*gpg, "--no-armor", "--export", args.signing_key])
        if not public_key:
            raise ValueError("The GPG signing key could not be exported")
        (args.output / "koxora-archive-keyring.gpg").write_bytes(public_key)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        shutil.rmtree(args.output)
        raise SystemExit(f"Cannot stage repository: {error}") from error


if __name__ == "__main__":
    main()
