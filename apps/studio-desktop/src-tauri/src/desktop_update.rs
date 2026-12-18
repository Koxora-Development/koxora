use std::time::Duration;

#[cfg(not(target_os = "windows"))]
use tauri::Manager;
use tauri::{
    async_runtime::Mutex,
    utils::{config::BundleType, platform::bundle_type},
    AppHandle, State, Url,
};
use tauri_plugin_updater::{Config, Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(15);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Default)]
pub(super) struct DesktopUpdates {
    state: Mutex<UpdateState>,
}

#[derive(Default)]
enum UpdateState {
    #[default]
    Empty,
    Available(Box<Update>),
    Restarting,
}

#[derive(PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Direct,
    #[cfg(target_os = "linux")]
    Apt,
    #[cfg(target_os = "linux")]
    Flatpak,
    Unconfigured,
}

#[derive(serde::Serialize)]
pub(super) struct Status {
    mode: Mode,
    version: String,
}

#[derive(serde::Serialize)]
pub(super) struct AvailableUpdate {
    version: String,
}

fn https_url(url: &Url) -> bool {
    url.scheme() == "https"
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
}

fn trusted_config(config: &Config) -> bool {
    config.require_signed_version
        && !config.allow_downgrades
        && !config.dangerous_insecure_transport_protocol
        && !config.dangerous_accept_invalid_certs
        && !config.dangerous_accept_invalid_hostnames
        && !config.pubkey.trim().is_empty()
        && !config.endpoints.is_empty()
        && config.endpoints.iter().all(https_url)
}

fn updater_configured(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| serde_json::from_value::<Config>(config.clone()).ok())
        .is_some_and(|config| trusted_config(&config))
}

#[cfg(target_os = "linux")]
fn appimage_file(path: &std::path::Path) -> bool {
    use std::{
        fs::OpenOptions,
        io::Read,
        os::unix::fs::{OpenOptionsExt, PermissionsExt},
    };

    if !path.is_absolute() {
        return false;
    }
    let Ok(mut file) = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW)
        .open(path)
    else {
        return false;
    };
    if !file
        .metadata()
        .is_ok_and(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0)
    {
        return false;
    }
    let mut prefix = [0; 11];
    file.read_exact(&mut prefix).is_ok() && &prefix[..4] == b"\x7fELF" && &prefix[8..] == b"AI\x02"
}

#[cfg(target_os = "macos")]
fn app_bundle() -> bool {
    fn contains_bundle(executable: &std::path::Path) -> Option<bool> {
        let macos = executable.parent()?;
        let contents = macos.parent()?;
        let bundle = contents.parent()?;
        Some(
            macos.ends_with("Contents/MacOS")
                && bundle.extension() == Some(std::ffi::OsStr::new("app"))
                && contents.join("Info.plist").is_file(),
        )
    }

    tauri::utils::platform::current_exe()
        .ok()
        .and_then(|executable| contains_bundle(&executable))
        .unwrap_or(false)
}

fn supported_direct_bundle(_app: &AppHandle, bundle: Option<BundleType>) -> bool {
    match bundle {
        #[cfg(target_os = "linux")]
        Some(BundleType::AppImage) => _app
            .env()
            .appimage
            .as_deref()
            .is_some_and(|path| appimage_file(path.as_ref())),
        #[cfg(target_os = "macos")]
        Some(BundleType::App) => app_bundle(),
        #[cfg(target_os = "windows")]
        Some(BundleType::Msi | BundleType::Nsis) => true,
        _ => false,
    }
}

fn update_mode(app: &AppHandle) -> Mode {
    if tauri::is_dev() || cfg!(debug_assertions) {
        return Mode::Unconfigured;
    }

    #[cfg(target_os = "linux")]
    if super::in_flatpak() {
        return Mode::Flatpak;
    }
    let bundle = bundle_type();
    #[cfg(target_os = "linux")]
    if bundle == Some(BundleType::Deb) {
        return Mode::Apt;
    }
    if updater_configured(app) && supported_direct_bundle(app, bundle) {
        Mode::Direct
    } else {
        Mode::Unconfigured
    }
}

#[cfg(not(target_os = "windows"))]
fn restart_without_arguments(app: &AppHandle) {
    let mut env = app.env();
    env.args_os.truncate(1);
    let restart_app = app.clone();
    let restart_env = env.clone();
    if app
        .run_on_main_thread(move || {
            restart_app.cleanup_before_exit();
            tauri::process::restart(&restart_env);
        })
        .is_err()
    {
        app.cleanup_before_exit();
        tauri::process::restart(&env);
    }
}

#[tauri::command]
pub(super) fn desktop_update_status(app: AppHandle) -> Status {
    Status {
        mode: update_mode(&app),
        version: app.package_info().version.to_string(),
    }
}

#[tauri::command]
pub(super) async fn desktop_update_check(
    app: AppHandle,
    updates: State<'_, DesktopUpdates>,
) -> Result<Option<AvailableUpdate>, &'static str> {
    if update_mode(&app) != Mode::Direct {
        return Err("unavailable");
    }
    let mut state = updates.state.try_lock().map_err(|_| "busy")?;
    if matches!(*state, UpdateState::Restarting) {
        return Err("busy");
    }
    *state = UpdateState::Empty;

    let builder = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .configure_client(|client| client.https_only(true));
    #[cfg(target_os = "windows")]
    let builder = {
        // Let the installer relaunch Koxora without forwarding the original document arguments.
        let installer_args: &[&str] = if bundle_type() == Some(BundleType::Msi) {
            &["AUTOLAUNCHAPP=True"]
        } else {
            &["/R", "/ARGS"]
        };
        builder
            .restart_after_install(false)
            .clear_installer_args()
            .installer_args(installer_args.iter().copied())
            // The plugin exits after launch succeeds. Preserve the active window if launch fails.
            .on_before_exit(|| {})
    };
    let updater = builder.build().map_err(|_| "check_failed")?;
    let Some(mut update) = updater.check().await.map_err(|_| "check_failed")? else {
        return Ok(None);
    };
    if !https_url(&update.download_url) {
        return Err("check_failed");
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    let result = AvailableUpdate {
        version: update.version.clone(),
    };
    *state = UpdateState::Available(Box::new(update));
    Ok(Some(result))
}

#[tauri::command]
pub(super) async fn desktop_update_install(
    app: AppHandle,
    updates: State<'_, DesktopUpdates>,
    version: String,
) -> Result<(), &'static str> {
    if update_mode(&app) != Mode::Direct {
        return Err("unavailable");
    }
    let mut state = updates.state.try_lock().map_err(|_| "busy")?;
    let update = match &*state {
        UpdateState::Available(update) if update.version == version => update,
        UpdateState::Restarting => return Err("busy"),
        _ => return Err("stale_update"),
    };

    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| "install_failed")?;
    // The Windows updater exits once it starts the installer.
    *state = UpdateState::Restarting;
    #[cfg(not(target_os = "windows"))]
    restart_without_arguments(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_https_without_userinfo_is_allowed() {
        assert!(https_url(
            &Url::parse("https://packages.example/koxora").unwrap()
        ));
        for url in [
            "http://packages.example/koxora",
            "https://user@packages.example/koxora",
            "https://:password@packages.example/koxora",
            "file:///tmp/koxora",
        ] {
            assert!(!https_url(&Url::parse(url).unwrap()), "{url}");
        }
    }

    #[test]
    fn configuration_requires_release_key_https_and_signed_versions() {
        let config = Config {
            pubkey: "release public key".into(),
            endpoints: vec![Url::parse("https://packages.example/koxora").unwrap()],
            require_signed_version: true,
            ..Config::default()
        };
        assert!(trusted_config(&config));
        assert!(!trusted_config(&Config::default()));
        for invalid in [
            Config {
                pubkey: " ".into(),
                ..config.clone()
            },
            Config {
                endpoints: vec![],
                ..config.clone()
            },
            Config {
                require_signed_version: false,
                ..config.clone()
            },
            Config {
                allow_downgrades: true,
                ..config.clone()
            },
            Config {
                dangerous_insecure_transport_protocol: true,
                ..config.clone()
            },
            Config {
                dangerous_accept_invalid_certs: true,
                ..config.clone()
            },
            Config {
                dangerous_accept_invalid_hostnames: true,
                ..config.clone()
            },
            Config {
                endpoints: vec![Url::parse("http://packages.example/koxora").unwrap()],
                ..config
            },
        ] {
            assert!(!trusted_config(&invalid));
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn appimage_requires_an_absolute_regular_executable_with_the_type_two_header() {
        use std::{fs, os::unix::fs::PermissionsExt, path::Path};

        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("Koxora.AppImage");
        fs::write(&path, b"\x7fELF\0\0\0\0AI\x02").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        assert!(!appimage_file(&path));
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        assert!(appimage_file(&path));
        assert!(!appimage_file(Path::new("Koxora.AppImage")));
        assert!(!appimage_file(directory.path()));
        fs::write(&path, b"\x7fELF\0\0\0\0\0\0\0").unwrap();
        assert!(!appimage_file(&path));
    }
}
