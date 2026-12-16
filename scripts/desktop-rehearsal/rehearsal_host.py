"""Install the first rehearsal package and scope all native host changes."""

from collections.abc import Callable, Iterator
from contextlib import ExitStack, closing, contextmanager
import ctypes
from functools import partial
import hashlib
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import signal
import socket
import ssl
import stat
import subprocess
import sys
import time
from typing import BinaryIO
from urllib.parse import urlsplit


APP_IDENTIFIER = "app.koxora.studio"
SYSTEM_KEYCHAIN = "/Library/Keychains/System.keychain"
MSI_UPGRADE_CODE = "{F590B635-D3F6-5763-AD20-2CD11E4705FF}"
MSI_ASSOCIATION = {
    "KOXORA_REHEARSAL_EXTENSION_KEY": r"HKLM:\Software\Classes\.koxora",
    "KOXORA_REHEARSAL_MSI_CLASS": r"HKLM:\Software\Classes\Koxora.Project.MSI",
    "KOXORA_REHEARSAL_DEFAULT_HANDLER": "Koxora.Rehearsal.ExistingHandler",
}


def _process_exit(process: subprocess.Popen) -> None:
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)


def _stop_appimage(process: subprocess.Popen) -> None:
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        pass
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    process.wait(timeout=10)


def _clear_path(path: Path) -> None:
    for attempt in range(5):
        try:
            if path.is_symlink() or path.is_file():
                path.unlink()
            elif path.exists():
                shutil.rmtree(path)
            return
        except OSError:
            if attempt == 4:
                raise
            time.sleep(1)


def _require_clean_paths(cleanup: ExitStack, paths: list[Path]) -> None:
    for path in paths:
        if path.exists() or path.is_symlink():
            raise RuntimeError(f"Rehearsal requires a fresh runner without {path}")
    for path in paths:
        cleanup.callback(_clear_path, path)


def _fingerprint(ca_cert: Path) -> str:
    # The certificate stores index certificates by SHA-1, independently of TLS verification.
    certificate = ssl.PEM_cert_to_DER_cert(ca_cert.read_text(encoding="ascii"))
    return hashlib.sha1(certificate, usedforsecurity=False).hexdigest().upper()


def _remove_linux_certificate(certificate_path: Path, log: BinaryIO) -> None:
    if certificate_path.is_file():
        subprocess.run(
            ["sudo", "-n", "rm", "--", certificate_path],
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=30,
        )
        subprocess.run(
            ["sudo", "-n", "update-ca-certificates", "--fresh"],
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=60,
        )


def _trust_linux_certificate(cleanup: ExitStack, ca_cert: Path, log: BinaryIO) -> None:
    # WebKitGTK uses GnuTLS system trust instead of the updater's SSL_CERT_FILE.
    certificate_path = Path("/usr/local/share/ca-certificates") / f"koxora-rehearsal-{_fingerprint(ca_cert)}.crt"
    if certificate_path.exists() or certificate_path.is_symlink():
        raise RuntimeError("Rehearsal requires a fresh certificate")
    cleanup.callback(_remove_linux_certificate, certificate_path, log)
    subprocess.run(
        ["sudo", "-n", "install", "-m", "0644", ca_cert, certificate_path],
        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=30,
    )
    subprocess.run(
        ["sudo", "-n", "update-ca-certificates"],
        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=60,
    )


def _start_linux(cleanup: ExitStack, package: Path, ca_cert: Path, directory: Path, log: BinaryIO) -> None:
    if os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted":
        _trust_linux_certificate(cleanup, ca_cert, log)
    environment = {
        **os.environ,
        "APPIMAGE_EXTRACT_AND_RUN": "1",
        "SSL_CERT_FILE": str(ca_cert),
    }
    for key in ("HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "TMPDIR"):
        target = directory / key.lower()
        target.mkdir(mode=0o700)
        cleanup.callback(_clear_path, target)
        environment[key] = str(target)

    executable = directory / "Koxora.AppImage"
    shutil.copyfile(package, executable)
    executable.chmod(stat.S_IRWXU)
    cleanup.callback(executable.unlink, missing_ok=True)
    process = subprocess.Popen(
        [executable], env=environment, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
    )
    cleanup.callback(_stop_appimage, process)


def _powershell(script: str, values: dict[str, str], log: BinaryIO) -> None:
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'; " + script],
        env={**os.environ, **values}, stdout=log, stderr=subprocess.STDOUT, check=True, timeout=60,
    )


def _nsis_command(executable: Path, arguments: list[str], final_argument: str) -> str:
    # NSIS treats /D and _?= specially: the unquoted path must be the final argument.
    return f"{subprocess.list2cmdline([str(executable), *arguments])} {final_argument}"


def _uninstall_windows(directory: Path, log: BinaryIO) -> None:
    uninstaller = directory / "uninstall.exe"
    if uninstaller.is_file():
        subprocess.run(
            _nsis_command(uninstaller, ["/S"], f"_?={directory}"),
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120,
        )


def _msi_product_codes() -> list[str]:
    # Enumerate only Koxora's WiX upgrade family. Win32_Product can repair unrelated programs.
    product_code = ctypes.create_unicode_buffer(39)
    codes = []
    while True:
        result = ctypes.windll.msi.MsiEnumRelatedProductsW(MSI_UPGRADE_CODE, 0, len(codes), product_code)
        if result == 259:  # ERROR_NO_MORE_ITEMS
            return codes
        if result:
            raise ctypes.WinError(result)
        codes.append(product_code.value)


def _check_msi_association(log: BinaryIO, executable: Path | None = None) -> None:
    _powershell(
        r"""
        $extension = Get-Item -LiteralPath $env:KOXORA_REHEARSAL_EXTENSION_KEY
        if ($extension.GetValue('') -ne $env:KOXORA_REHEARSAL_DEFAULT_HANDLER) {
            throw 'The MSI changed the existing .koxora default extension handler'
        }
        $openWithPath = Join-Path $env:KOXORA_REHEARSAL_EXTENSION_KEY 'OpenWithProgids'
        $openWith = Get-Item -LiteralPath $openWithPath -ErrorAction SilentlyContinue
        $registered = $openWith -and ($openWith.GetValueNames() -contains 'Koxora.Project.MSI')
        if ($env:KOXORA_REHEARSAL_EXE) {
            if (!$registered) { throw 'The MSI Open With registration is missing' }
            $commandPath = Join-Path $env:KOXORA_REHEARSAL_MSI_CLASS 'shell\open\command'
            $command = (Get-Item -LiteralPath $commandPath).GetValue('')
            if ($command -ne ('"' + $env:KOXORA_REHEARSAL_EXE + '" "%1"')) {
                throw 'The MSI Open With command does not open the project in the rehearsal installation'
            }
        } elseif ($registered -or (Test-Path -LiteralPath $env:KOXORA_REHEARSAL_MSI_CLASS)) {
            throw 'MSI Open With entries remain after uninstall'
        }
        """,
        {**MSI_ASSOCIATION, "KOXORA_REHEARSAL_EXE": str(executable) if executable else ""},
        log,
    )


def _uninstall_msi(log: BinaryIO) -> None:
    # A major upgrade replaces A's ProductCode. Uninstall the registered product, even if B failed.
    for product_code in _msi_product_codes():
        result = subprocess.run(
            ["msiexec.exe", "/x", product_code, "/qn", "/norestart"],
            stdout=log, stderr=subprocess.STDOUT, timeout=180,
        )
        if result.returncode not in (0, 1605, 1614, 3010):
            result.check_returncode()
    if _msi_product_codes():
        raise RuntimeError("The rehearsal MSI is still registered after uninstall")
    _check_msi_association(log)


def _install_msi(cleanup: ExitStack, package: Path, installed: Path, log: BinaryIO) -> None:
    if _msi_product_codes():
        raise RuntimeError("MSI rehearsal requires a fresh runner without an existing Koxora MSI")
    _powershell(
        r"""
        if ((Test-Path -LiteralPath $env:KOXORA_REHEARSAL_EXTENSION_KEY) -or
            (Test-Path -LiteralPath $env:KOXORA_REHEARSAL_MSI_CLASS)) {
            throw 'MSI rehearsal requires a fresh runner without previous machine-wide .koxora associations'
        }
        """,
        MSI_ASSOCIATION, log,
    )
    cleanup.callback(
        _powershell,
        'if (Test-Path -LiteralPath $env:KOXORA_REHEARSAL_EXTENSION_KEY) '
        '{ Remove-Item -LiteralPath $env:KOXORA_REHEARSAL_EXTENSION_KEY -Recurse -Force }',
        MSI_ASSOCIATION, log,
    )
    _powershell(
        'New-Item -Path $env:KOXORA_REHEARSAL_EXTENSION_KEY '
        '-Value $env:KOXORA_REHEARSAL_DEFAULT_HANDLER | Out-Null',
        MSI_ASSOCIATION, log,
    )
    cleanup.callback(_uninstall_msi, log)
    command = subprocess.list2cmdline([
        "msiexec.exe", "/i", str(package), "/qn", "/norestart",
        "/L*v", str(installed.parent / "msi-install.log"),
    ])
    subprocess.run(
        f'{command} INSTALLDIR="{installed}"',
        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=180,
    )


def _check_msi_installation(directory: Path, log: BinaryIO) -> str:
    codes = _msi_product_codes()
    if len(codes) != 1:
        raise RuntimeError(f"Expected one registered Koxora MSI, found {len(codes)}")
    product_code, = codes
    uninstall_key = rf"HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{product_code}"
    _powershell(
        r"""
        $location = Get-ItemPropertyValue -LiteralPath $env:KOXORA_REHEARSAL_MSI_UNINSTALL_KEY -Name InstallLocation
        if ($location.TrimEnd('\') -ne $env:KOXORA_REHEARSAL_INSTALL_DIR) {
            throw 'The MSI is not installed per machine in the rehearsal directory'
        }
        """,
        {
            "KOXORA_REHEARSAL_MSI_UNINSTALL_KEY": uninstall_key,
            "KOXORA_REHEARSAL_INSTALL_DIR": str(directory),
        },
        log,
    )
    _check_msi_association(log, directory / "koxora-desktop.exe")
    print(f"Verified machine-wide MSI {product_code} at the rehearsal path with Open With registration", flush=True)
    return product_code


def _windows_diagnostics(process: subprocess.Popen, debug_port: int, browser_log: Path, log: BinaryIO) -> None:
    log.write(f"Windows rehearsal launcher {process.pid} exit status: {process.poll()}\n".encode())
    try:
        with closing(HTTPConnection("127.0.0.1", debug_port, timeout=4)) as connection:
            connection.request("GET", "/json/list")
            response = connection.getresponse()
            if response.status != 200:
                raise ValueError(f"Debugger returned HTTP {response.status}")
            targets = json.loads(response.read(64 * 1024))
        if not isinstance(targets, list):
            raise ValueError("Debugger did not return a target list")
        for target in targets:
            if not isinstance(target, dict):
                continue
            url = urlsplit(target.get("url", ""))
            origin = f"{url.scheme}://{url.hostname or ''}"
            log.write(f"WebView2 target: {target.get('type')} {origin}\n".encode())
    except (HTTPException, OSError, ValueError, TypeError) as error:
        log.write(f"WebView2 debugger did not return targets: {error}\n".encode())
    try:
        with browser_log.open("rb") as output:
            output.seek(max(0, browser_log.stat().st_size - 8192))
            log.write(b"WebView2 log tail:\n" + output.read())
    except OSError as error:
        log.write(f"WebView2 log unavailable: {error}\n".encode())
    log.flush()


def _start_windows(
    cleanup: ExitStack, package: Path, ca_cert: Path, directory: Path, log: BinaryIO,
    *, msi: bool = False,
) -> Callable[[], None]:
    fingerprint = _fingerprint(ca_cert)
    # User-root imports can require a confirmation dialog on hosted Windows runners.
    root_certificate = rf"Cert:\LocalMachine\Root\{fingerprint}"
    manufacturer_key = r"HKCU:\Software\koxora\Koxora"
    uninstall_key = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Koxora"
    values = {
        "KOXORA_REHEARSAL_CERT": str(ca_cert),
        "KOXORA_REHEARSAL_CERT_STORE": root_certificate,
        "KOXORA_REHEARSAL_INSTALL_KEY": manufacturer_key,
        "KOXORA_REHEARSAL_UNINSTALL_KEY": uninstall_key,
    }
    _require_clean_paths(cleanup, [
        Path(os.environ["APPDATA"]) / APP_IDENTIFIER,
        Path(os.environ["LOCALAPPDATA"]) / APP_IDENTIFIER,
        Path(os.environ["LOCALAPPDATA"]) / "Koxora",
    ])
    _powershell(
        'if ((Test-Path -LiteralPath $env:KOXORA_REHEARSAL_CERT_STORE) -or '
        '(Test-Path -LiteralPath $env:KOXORA_REHEARSAL_INSTALL_KEY) -or '
        '(Test-Path -LiteralPath $env:KOXORA_REHEARSAL_UNINSTALL_KEY)) '
        '{ throw "Rehearsal requires a fresh certificate and no existing Koxora installation" }',
        values, log,
    )
    cleanup.callback(
        _powershell,
        'if (Test-Path -LiteralPath $env:KOXORA_REHEARSAL_CERT_STORE) '
        '{ Remove-Item -LiteralPath $env:KOXORA_REHEARSAL_CERT_STORE -Force }',
        values, log,
    )
    _powershell(
        'Import-Certificate -FilePath $env:KOXORA_REHEARSAL_CERT '
        r'-CertStoreLocation Cert:\LocalMachine\Root | Out-Null; '
        'if (!(Test-Path -LiteralPath $env:KOXORA_REHEARSAL_CERT_STORE)) { throw "CA import failed" }',
        values, log,
    )

    installed = directory / "installed"
    executable = installed / "koxora-desktop.exe"
    cleanup.callback(_clear_path, installed)
    cleanup.callback(
        _powershell,
        'if (Test-Path -LiteralPath $env:KOXORA_REHEARSAL_INSTALL_KEY) '
        '{ Remove-Item -LiteralPath $env:KOXORA_REHEARSAL_INSTALL_KEY -Recurse -Force }',
        values, log,
    )
    if msi:
        _install_msi(cleanup, package, installed, log)
    else:
        cleanup.callback(_uninstall_windows, installed, log)
        subprocess.run(
            _nsis_command(package, ["/S", "/NS"], f"/D={installed}"),
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=180,
        )
    if not executable.is_file():
        installer = "MSI" if msi else "NSIS"
        raise RuntimeError(f"{installer} did not install Koxora at {executable}")
    with socket.socket() as port_probe:
        port_probe.bind(("127.0.0.1", 0))
        debug_port = port_probe.getsockname()[1]
    browser_log = directory / "webview2.log"
    browser_arguments = (
        f'--enable-logging --log-file="{browser_log}" '
        f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={debug_port}"
    )
    if not msi:
        # The test driver reports to a separate loopback origin. MSI builds embed this override.
        browser_arguments += " --disable-features=LocalNetworkAccessChecks"
    process = subprocess.Popen(
        [executable], cwd=installed,
        env={**os.environ, "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": browser_arguments},
        stdout=log, stderr=subprocess.STDOUT,
    )
    log.write(f"Windows rehearsal launched {executable} as PID {process.pid}\n".encode())
    log.flush()
    cleanup.callback(_process_exit, process)
    cleanup.callback(
        _powershell,
        'Get-Process | Where-Object { $_.Path -eq $env:KOXORA_REHEARSAL_EXE } '
        '| Stop-Process -Force',
        {"KOXORA_REHEARSAL_EXE": str(executable)}, log,
    )
    return partial(_windows_diagnostics, process, debug_port, browser_log, log)


def _mac_certificate_installed(fingerprint: str) -> bool:
    certificates = subprocess.check_output(
        ["security", "find-certificate", "-a", "-Z", SYSTEM_KEYCHAIN], timeout=30, text=True,
    )
    return fingerprint in certificates


def _remove_mac_certificate(fingerprint: str, log: BinaryIO) -> None:
    if not _mac_certificate_installed(fingerprint):
        return
    delete = ["sudo", "-n", "security", "delete-certificate"]
    certificate = ["-Z", fingerprint, SYSTEM_KEYCHAIN]
    try:
        subprocess.run(
            [*delete, "-t", *certificate],
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=10,
        )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        if _mac_certificate_installed(fingerprint):
            subprocess.run(
                [*delete, *certificate],
                stdout=log, stderr=subprocess.STDOUT, check=True, timeout=30,
            )
    if _mac_certificate_installed(fingerprint):
        raise RuntimeError("The rehearsal CA was not removed from the system keychain")


def _stop_mac_app(executable: Path) -> None:
    processes = subprocess.check_output(["ps", "-axww", "-o", "pid=", "-o", "command="], text=True, timeout=30)
    for line in processes.splitlines():
        fields = line.split(maxsplit=1)
        if len(fields) == 2 and (fields[1] == str(executable) or fields[1].startswith(f"{executable} ")):
            try:
                os.kill(int(fields[0]), signal.SIGKILL)
            except ProcessLookupError:
                pass


def _start_macos(cleanup: ExitStack, package: Path, ca_cert: Path, directory: Path, log: BinaryIO) -> None:
    home_library = Path.home() / "Library"
    _require_clean_paths(cleanup, [
        home_library / folder / APP_IDENTIFIER
        for folder in ("Application Support", "Caches", "WebKit", "HTTPStorages")
    ] + [
        home_library / "Preferences" / f"{APP_IDENTIFIER}.plist",
        home_library / "Saved Application State" / f"{APP_IDENTIFIER}.savedState",
    ])
    fingerprint = _fingerprint(ca_cert)
    if _mac_certificate_installed(fingerprint):
        raise RuntimeError("Rehearsal requires a fresh certificate")
    cleanup.callback(_remove_mac_certificate, fingerprint, log)
    subprocess.run(
        ["sudo", "-n", "security", "add-trusted-cert", "-d", "-r", "trustRoot", "-k", SYSTEM_KEYCHAIN, ca_cert],
        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=30,
    )

    mount = directory / "mounted"
    mount.mkdir()
    cleanup.callback(_clear_path, mount)
    subprocess.run(
        ["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", mount, package],
        stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120,
    )
    bundle = directory / "Koxora.app"
    cleanup.callback(_clear_path, bundle)
    try:
        subprocess.run(
            ["ditto", mount / "Koxora.app", bundle],
            stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120,
        )
    finally:
        subprocess.run(
            ["hdiutil", "detach", mount], stdout=log, stderr=subprocess.STDOUT, check=True, timeout=60,
        )

    with (bundle / "Contents/Info.plist").open("rb") as plist:
        metadata = plistlib.load(plist)
    executable_name = metadata["CFBundleExecutable"]
    if metadata["CFBundleIdentifier"] != APP_IDENTIFIER or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", executable_name):
        raise RuntimeError("Unexpected application metadata in DMG")
    executable = bundle / "Contents/MacOS" / executable_name
    subprocess.run(["lipo", executable, "-verify_arch", "arm64", "x86_64"], check=True, timeout=30)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", bundle], check=True, timeout=30)
    signature = subprocess.check_output(["codesign", "--display", "--verbose=2", bundle], stderr=subprocess.STDOUT, text=True, timeout=30)
    if "Signature=adhoc" not in signature:
        raise RuntimeError("The macOS rehearsal must use ad-hoc bundle signing")
    process = subprocess.Popen([executable], stdout=log, stderr=subprocess.STDOUT)
    cleanup.callback(_process_exit, process)
    cleanup.callback(_stop_mac_app, executable)


@contextmanager
def run_installed(platform: str, package: Path, ca_cert: Path, directory: Path) -> Iterator[None]:
    """Start version A and leave the installed Koxora free to restart into B."""
    expected_platforms = {"linux": "linux", "windows": "win32", "windows-msi": "win32", "macos": "darwin"}
    if expected_platforms.get(platform) != sys.platform:
        raise RuntimeError(f"Cannot rehearse {platform} on {sys.platform}")
    if platform != "linux" and os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Native certificate and installer changes require a disposable GitHub-hosted runner")

    package = package.resolve(strict=True)
    ca_cert = ca_cert.resolve(strict=True)
    directory = directory.resolve()
    directory.mkdir(parents=True, exist_ok=True)
    if any(directory.iterdir()):
        raise RuntimeError(f"Expected a fresh rehearsal host directory: {directory}")

    starters = {
        "linux": _start_linux,
        "windows": _start_windows,
        "windows-msi": partial(_start_windows, msi=True),
        "macos": _start_macos,
    }
    with (directory / "native.log").open("wb") as log, ExitStack() as cleanup:
        diagnose = starters[platform](cleanup, package, ca_cert, directory, log)
        try:
            if platform == "windows-msi":
                install_directory = directory / "installed"
                old_product = _check_msi_installation(install_directory, log)
            yield
            if platform == "windows-msi" and _check_msi_installation(install_directory, log) == old_product:
                raise RuntimeError("The MSI upgrade did not replace the original ProductCode")
        except Exception:
            if diagnose is not None:
                diagnose()
            raise
