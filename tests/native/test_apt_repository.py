"""Exercise the Koxora APT repository with disposable packages and a test key."""

import filecmp
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
STAGING_SCRIPT = ROOT / "scripts/build-apt-repository.py"
BUILT_DEB_DIR = os.environ.get("KOXORA_APT_TEST_DEB_DIR")
APT_GET = shutil.which("apt-get", path=os.defpath)
APT_CACHE = shutil.which("apt-cache", path=os.defpath)
HAS_TOOLS = APT_GET and APT_CACHE and all(
    shutil.which(tool) for tool in ("dpkg", "dpkg-deb", "dpkg-scanpackages", "gpg", "gpgconf")
)


@unittest.skipUnless(HAS_TOOLS, "Debian packaging, APT and GPG tools are required")
class AptRepository(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scratch = tempfile.TemporaryDirectory()
        cls.addClassCleanup(scratch.cleanup)
        cls.gpg_home = Path(scratch.name) / "gnupg"
        cls.gpg_home.mkdir(mode=0o700)
        cls.addClassCleanup(
            subprocess.run, ["gpgconf", "--homedir", cls.gpg_home, "--kill", "gpg-agent"],
            check=True,
        )
        cls.fingerprint = cls.generate_key(cls.gpg_home)

    @staticmethod
    def generate_key(gpg_home, *, passphrase="", usage="sign"):
        gpg = ["gpg", "--homedir", gpg_home, "--batch"]
        subprocess.run(
            [
                *gpg, "--pinentry-mode", "loopback", "--passphrase-fd", "0", "--quick-generate-key",
                "Koxora APT Test <apt-test@example.invalid>", "ed25519", usage, "0",
            ],
            input=f"{passphrase}\n".encode(),
            check=True,
            capture_output=True,
        )
        keys = subprocess.check_output([*gpg, "--with-colons", "--list-keys"], text=True)
        return next(line.split(":")[9] for line in keys.splitlines() if line.startswith("fpr:"))

    def package(self, root, name, version):
        source = root / f"{name}-{version}"
        (source / "DEBIAN").mkdir(parents=True)
        (source / "DEBIAN").chmod(0o755)
        (source / "DEBIAN/control").write_text(
            f"Package: {name}\nVersion: {version}\nArchitecture: amd64\n"
            "Maintainer: Koxora APT Test <apt-test@example.invalid>\nDescription: Test fixture\n",
            encoding="utf-8",
        )
        package = root / f"{source.name}.deb"
        build = subprocess.run(["dpkg-deb", "--build", source, package], text=True, capture_output=True)
        self.assertEqual(build.returncode, 0, build.stderr)
        return package

    def stage(self, output, *packages, fingerprint=None, gpg_home=None, passphrase=None):
        signing_options = [] if passphrase is None else ["--passphrase-stdin"]
        return subprocess.run(
            [
                sys.executable, STAGING_SCRIPT, "--output", output,
                "--signing-key", fingerprint or self.fingerprint,
                "--gpg-home", gpg_home or self.gpg_home, *signing_options, *packages,
            ],
            input=None if passphrase is None else f"{passphrase}\n",
            text=True,
            capture_output=True,
        )

    def apt_environment(self, root, repository, status=""):
        root.chmod(0o755)
        sources = root / "etc/apt/sources.list.d"
        sources.mkdir(parents=True)
        (sources.parent / "apt.conf.d").mkdir()
        (sources.parent / "preferences.d").mkdir()
        (sources / "koxora.sources").write_text(
            f"Types: deb\nURIs: {repository.as_uri()}\nSuites: stable\nComponents: main\n"
            f"Architectures: amd64\nSigned-By: {repository / 'koxora-archive-keyring.gpg'}\n",
            encoding="utf-8",
        )
        state = root / "var/lib/apt"
        (state / "lists/partial").mkdir(parents=True)
        (state / "status").write_text(status, encoding="utf-8")
        (root / "var/cache/apt/archives/partial").mkdir(parents=True)
        configuration = root / "apt.conf"
        configuration.write_text(
            f'Dir "{root}";\nDir::State::status "status";\nAPT::Architecture "amd64";\n',
            encoding="utf-8",
        )
        apt_env = {**os.environ, "APT_CONFIG": str(configuration), "LC_ALL": "C"}
        update = subprocess.run([APT_GET, "update"], env=apt_env, text=True, capture_output=True)
        self.assertEqual(update.returncode, 0, update.stdout + update.stderr)
        return apt_env

    @unittest.skipUnless(BUILT_DEB_DIR, "No desktop bundle was supplied")
    def test_apt_offers_the_packaged_deb_for_a_fresh_install(self):
        packages = list(Path(BUILT_DEB_DIR).glob("*.deb"))
        self.assertEqual(len(packages), 1, "Expected one built Koxora DEB")
        package = packages[0]
        version = subprocess.check_output(["dpkg-deb", "--field", package, "Version"], text=True).strip()
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            repository = root / "repository"
            result = self.stage(repository, package)
            self.assertEqual(result.returncode, 0, result.stderr)

            apt_env = self.apt_environment(root, repository)
            candidate = subprocess.check_output([APT_CACHE, "policy", "koxora"], env=apt_env, text=True)
            self.assertIn("Installed: (none)", candidate)
            self.assertIn(f"Candidate: {version}\n", candidate)
            download = subprocess.run(
                [APT_GET, "download", "koxora"], cwd=root, env=apt_env, text=True, capture_output=True,
            )
            self.assertEqual(download.returncode, 0, download.stdout + download.stderr)
            downloaded = list(root.glob("koxora_*.deb"))
            self.assertEqual(len(downloaded), 1, download.stdout + download.stderr)
            self.assertTrue(filecmp.cmp(downloaded[0], package, shallow=False))

            # Simulate the runtime boundary without consulting or updating host packages.
            status = root / "var/lib/apt/status"
            cases = (
                ("2.36", "libssl3", "libc6"),
                ("2.39", None, "libssl3"),
                ("2.39", "libssl3", None),
                ("2.39", "libssl3t64", None),
                ("2.41", "libssl3t64", None),
            )
            for libc, ssl, missing in cases:
                with self.subTest(libc=libc, ssl=ssl):
                    libraries = {"libc6": libc, "libgtk-3-0": "3.24", "libwebkit2gtk-4.1-0": "2.50"}
                    if ssl:
                        libraries[ssl] = "3.0"
                    status.write_text(
                        "".join(
                            f"Package: {name}\nStatus: install ok installed\nVersion: {installed}\n"
                            "Architecture: amd64\nDescription: Test runtime\n\n"
                            for name, installed in libraries.items()
                        ),
                        encoding="utf-8",
                    )
                    # Equal-length edits within one second can reuse a stale APT cache.
                    plan = subprocess.run(
                        [APT_GET, "-o", "Dir::Cache::pkgcache=", "--simulate", "install", "koxora"],
                        env=apt_env, text=True, capture_output=True,
                    )
                    output = plan.stdout + plan.stderr
                    if missing:
                        self.assertNotEqual(plan.returncode, 0, output)
                        self.assertIn(missing, output)
                    else:
                        self.assertEqual(plan.returncode, 0, output)
                        self.assertIn("Inst koxora", output)

    def test_apt_trusts_the_staged_repository_and_finds_an_upgrade(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            repository = root / "repository"
            old = self.package(root, "koxora", "0.1.0")
            new = self.package(root, "koxora", "0.2.0")
            result = self.stage(repository, old, new)
            self.assertEqual(result.returncode, 0, result.stderr)

            apt_env = self.apt_environment(
                root, repository,
                "Package: koxora\nStatus: install ok installed\nVersion: 0.1.0\nArchitecture: amd64\n"
                "Maintainer: Koxora APT Test <apt-test@example.invalid>\nDescription: Test fixture\n",
            )
            candidate = subprocess.check_output([APT_CACHE, "policy", "koxora"], env=apt_env, text=True)
            self.assertIn("Installed: 0.1.0", candidate)
            self.assertIn("Candidate: 0.2.0", candidate)
            plan = subprocess.check_output([APT_GET, "--simulate", "install", "koxora"], env=apt_env, text=True)
            self.assertIn("Inst koxora [0.1.0] (0.2.0", plan)
            download = subprocess.run(
                [APT_GET, "--download-only", "--yes", "install", "koxora"],
                env=apt_env, text=True, capture_output=True,
            )
            self.assertEqual(download.returncode, 0, download.stdout + download.stderr)

            # APT refuses an index whose signature no longer matches the metadata.
            release = repository / "dists/stable/InRelease"
            release.write_bytes(release.read_bytes().replace(b"Origin: Koxora", b"Origin: Altered"))
            lists = root / "var/lib/apt/lists"
            shutil.rmtree(lists)
            (lists / "partial").mkdir(parents=True)
            update = subprocess.run([APT_GET, "update"], env=apt_env, text=True, capture_output=True)
            self.assertNotEqual(update.returncode, 0, update.stdout + update.stderr)
            self.assertRegex(update.stderr, r"(?i)BADSIG|bad signature|signature verification failed")

    def test_apt_fetches_the_staged_package_indexes_by_hash(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            repository = root / "repository"
            package = self.package(root, "koxora", "0.1.0")
            result = self.stage(repository, package)
            self.assertEqual(result.returncode, 0, result.stderr)

            distribution = repository / "dists/stable"
            release = (distribution / "Release").read_text(encoding="utf-8").splitlines()
            self.assertIn("Acquire-By-Hash: yes", release)
            for name in ("Packages", "Packages.gz"):
                path = distribution / "main/binary-amd64" / name
                content = path.read_bytes()
                digest = sha256(content).hexdigest()
                self.assertIn(f" {digest} {len(content)} main/binary-amd64/{name}", release)
                self.assertEqual((path.parent / "by-hash/SHA256" / digest).read_bytes(), content)
                path.unlink()

            apt_env = self.apt_environment(root, repository)
            candidate = subprocess.check_output([APT_CACHE, "policy", "koxora"], env=apt_env, text=True)
            self.assertIn("Candidate: 0.1.0\n", candidate)

    def test_apt_signs_with_a_passphrase_protected_archive_subkey(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            archive_home = root / "archive"
            runner_home = root / "runner"
            for home in (archive_home, runner_home):
                home.mkdir(mode=0o700)

            passphrase = "  fixture 'signing passphrase'  "
            key_input = f"{passphrase}\n".encode()
            gpg = [
                "gpg", "--homedir", archive_home, "--batch",
                "--pinentry-mode", "loopback", "--passphrase-fd", "0",
            ]
            try:
                fingerprint = self.generate_key(archive_home, passphrase=passphrase, usage="cert")
                subprocess.run(
                    [*gpg, "--quick-add-key", fingerprint, "ed25519", "sign", "0"],
                    input=key_input, check=True, capture_output=True,
                )
                subkey = subprocess.check_output(
                    [*gpg, "--export-secret-subkeys", fingerprint], input=key_input,
                )
                subprocess.run(
                    ["gpg", "--homedir", runner_home, "--batch", "--import"],
                    input=subkey, check=True, capture_output=True,
                )

                repository = root / "repository"
                package = self.package(root, "koxora", "0.1.0")
                stage_options = {"fingerprint": fingerprint, "gpg_home": runner_home}
                wrong = "fixture-wrong-passphrase"
                with self.subTest("incorrect passphrase"):
                    result = self.stage(repository, package, passphrase=wrong, **stage_options)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertNotIn(wrong, result.stdout + result.stderr)
                    self.assertFalse(repository.exists())
                with self.subTest("multiline input"):
                    result = self.stage(repository, package, passphrase=f"{passphrase}\nextra", **stage_options)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("requires one nonempty passphrase line", result.stderr)
                    self.assertNotIn(passphrase, result.stdout + result.stderr)
                    self.assertFalse(repository.exists())

                result = self.stage(repository, package, passphrase=passphrase, **stage_options)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn(passphrase, result.stdout + result.stderr)
                apt_env = self.apt_environment(root, repository)
                candidate = subprocess.check_output([APT_CACHE, "policy", "koxora"], env=apt_env, text=True)
                self.assertIn("Candidate: 0.1.0\n", candidate)
            finally:
                for home in (runner_home, archive_home):
                    subprocess.run(["gpgconf", "--homedir", home, "--kill", "gpg-agent"], check=True)

    def test_rejects_foreign_or_duplicate_packages_and_existing_output(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            repository = root / "repository"
            foreign = self.package(root, "unrelated", "0.1.0")
            package = self.package(root, "koxora", "0.1.0")
            for packages, message in (
                ([foreign], "Expected Package=koxora and Architecture=amd64"),
                ([package, package], "Duplicate Debian package filename"),
            ):
                with self.subTest(message=message):
                    result = self.stage(repository, *packages)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(message, result.stderr)
                    self.assertFalse(repository.exists())

            repository.mkdir()
            marker = repository / "keep"
            marker.touch()
            result = self.stage(repository, package)
            self.assertNotEqual(result.returncode, 0)
            self.assertTrue(marker.exists())
