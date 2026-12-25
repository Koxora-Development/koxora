#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod ai;
mod ai_error;
mod ai_features;
mod ai_requests;
mod ai_stream;
mod ai_tools;
mod desktop_update;
mod dialog_directory;
mod export;
mod integration;
mod links;
mod location;
mod opening;
mod storage;
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, MessageDialogButtons, MessageDialogKind};
fn ai_directory(app: &tauri::AppHandle) -> Result<std::path::PathBuf, &'static str> {
    #[cfg(target_os = "linux")]
    if in_flatpak() {
        return Err("unavailable");
    }
    app.path().app_config_dir().map_err(|_| "settings")
}
#[tauri::command]
async fn ai_settings(
    app: tauri::AppHandle,
    change: Option<ai::Change>,
) -> Result<ai::Settings, &'static str> {
    let directory = ai_directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || ai::settings(&directory, change))
        .await
        .map_err(|_| "settings")?
}
#[tauri::command]
fn ai_cancel(
    requests: tauri::State<'_, ai_requests::Requests>,
    request_id: String,
) -> Result<(), ai_error::AiError> {
    requests.cancel(request_id)
}
#[tauri::command]
async fn ai_models(
    app: tauri::AppHandle,
    provider: ai::Provider,
    origin: String,
    key: Option<String>,
    details: Option<bool>,
    request_id: Option<String>,
) -> Result<ai::Models, ai_error::AiError> {
    let directory = ai_directory(&app)?;
    app.state::<ai_requests::Requests>()
        .run(
            request_id,
            move || ai::prepare_models(&directory, provider, origin, key),
            |prepared| ai::models(prepared, details.unwrap_or(false)),
        )
        .await
}
#[tauri::command]
async fn ai_filter_models(
    app: tauri::AppHandle,
    patterns: Vec<String>,
    models: Vec<String>,
) -> Result<Vec<String>, &'static str> {
    ai_directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || ai::filter_models(patterns, models))
        .await
        .map_err(|_| "invalid")?
}
#[tauri::command]
async fn ai_test(
    app: tauri::AppHandle,
    provider: ai::Provider,
    origin: String,
    model: String,
    key: Option<String>,
    reasoning_off: bool,
    request_id: Option<String>,
) -> Result<Option<ai_features::Features>, ai_error::AiError> {
    let directory = ai_directory(&app)?;
    app.state::<ai_requests::Requests>()
        .run(
            request_id,
            move || ai::prepare_test(&directory, provider, origin, model, key, reasoning_off),
            ai::probe,
        )
        .await
}
#[tauri::command]
async fn ai_chat(
    app: tauri::AppHandle,
    request: ai::Request,
    progress: tauri::ipc::Channel<String>,
    request_id: Option<String>,
) -> Result<ai::Reply, ai_error::AiError> {
    let directory = ai_directory(&app)?;
    app.state::<ai_requests::Requests>()
        .run(
            request_id,
            move || ai::prepare(&directory, request),
            |prepared| {
                ai::stream(prepared, move |delta| {
                    let _ = progress.send(delta);
                })
            },
        )
        .await
}
#[tauri::command]
async fn appimage_integration(action: integration::Action) -> Result<integration::Status, String> {
    tauri::async_runtime::spawn_blocking(move || integration::run(action))
        .await
        .map_err(|_| "integrationFailed".to_owned())?
}
fn location(app: &tauri::AppHandle) -> Result<location::Location, String> {
    location::Location::acquire(
        &app.path().app_config_dir().map_err(|_| "storage")?,
        &app.path()
            .app_data_dir()
            .map_err(|_| "storage")?
            .join("projects-v1"),
    )
}
fn dialog_preference(app: &tauri::AppHandle) -> dialog_directory::Preference {
    #[cfg(target_os = "linux")]
    let appimage_dir = std::env::var_os("APPDIR").map(Into::into);
    #[cfg(not(target_os = "linux"))]
    let appimage_dir = None;
    dialog_directory::Preference::new(app.path().app_config_dir().ok(), appimage_dir)
}
fn project_file_dialog(
    app: &tauri::AppHandle,
    window: &tauri::WebviewWindow,
    preference: &dialog_directory::Preference,
) -> FileDialogBuilder<tauri::Wry> {
    let dialog = app.dialog().file().set_parent(window);
    let paths = app.path();
    match preference.initial_dir(paths.document_dir().ok(), paths.home_dir().ok()) {
        Some(directory) => dialog.set_directory(directory),
        None => dialog,
    }
}
#[tauri::command]
fn storage_status(app: tauri::AppHandle) -> Result<location::Status, String> {
    location(&app)?.status()
}
#[tauri::command]
fn storage_keep(app: tauri::AppHandle) -> Result<(), String> {
    location(&app)?.keep()
}
#[tauri::command]
fn storage_open(app: tauri::AppHandle) -> Result<(), String> {
    links::open_folder(&location(&app)?.root()?)
}
#[tauri::command]
async fn storage_change(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    title: String,
    restore: bool,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let chosen = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(title)
            .blocking_pick_folder();
        let Some(chosen) = chosen else {
            return Ok(false);
        };
        let path = chosen.into_path().map_err(|_| "storage")?;
        location(&app)?.change(&path, restore)?;
        Ok(true)
    })
    .await
    .map_err(|_| "storage".to_owned())?
}
#[tauri::command]
fn project_list(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    {
        let location = location(&app)?;
        storage::list(&location.root()?)
    }
}
#[tauri::command]
fn project_read(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    {
        let location = location(&app)?;
        storage::read(&location.root()?, &id)
    }
}
#[tauri::command]
fn project_read_previous(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    {
        let location = location(&app)?;
        storage::read_previous(&location.root()?, &id)
    }
}
#[tauri::command]
fn project_write(
    app: tauri::AppHandle,
    id: String,
    expected: Option<String>,
    value: String,
) -> Result<(), String> {
    {
        let location = location(&app)?;
        storage::write(&location.root()?, &id, expected.as_deref(), &value)
    }
}
#[tauri::command]
async fn project_transfer(
    app: tauri::AppHandle,
    source: storage::Update,
    destination: storage::Update,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let location = location(&app)?;
        storage::transfer(&location.root()?, source, destination)
    })
    .await
    .map_err(|_| "partial".to_owned())?
}
#[tauri::command]
async fn project_remove(app: tauri::AppHandle, id: String, expected: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let location = location(&app)?;
        storage::remove(&location.root()?, &id, &expected)
    })
    .await
    .map_err(|_| "storage".to_owned())?
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportLabels {
    title: String,
    filter: String,
    overwrite_title: String,
    overwrite_message: String,
    overwrite: String,
    cancel: String,
}
#[tauri::command]
async fn project_export(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    suggested_name: String,
    bytes: Vec<u8>,
    labels: ExportLabels,
) -> Result<Option<String>, String> {
    export_file(
        app,
        window,
        export::Format::Project,
        suggested_name,
        bytes,
        labels,
    )
    .await
}
#[tauri::command]
async fn dataset_export(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    suggested_name: String,
    bytes: Vec<u8>,
    labels: ExportLabels,
) -> Result<Option<String>, String> {
    export_file(
        app,
        window,
        export::Format::Csv,
        suggested_name,
        bytes,
        labels,
    )
    .await
}
#[tauri::command]
async fn diagram_export(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    format: export::DiagramFormat,
    suggested_name: String,
    bytes: Vec<u8>,
    labels: ExportLabels,
) -> Result<Option<String>, String> {
    export_file(
        app,
        window,
        export::Format::Diagram(format),
        suggested_name,
        bytes,
        labels,
    )
    .await
}
async fn export_file(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    format: export::Format,
    suggested_name: String,
    bytes: Vec<u8>,
    labels: ExportLabels,
) -> Result<Option<String>, String> {
    // Blocking dialog APIs run on a worker; the main event loop stays responsive.
    tauri::async_runtime::spawn_blocking(move || {
        let preference = dialog_preference(&app);
        let result = export::save_as(
            format,
            &bytes,
            || {
                project_file_dialog(&app, &window, &preference)
                    .set_title(&labels.title)
                    .add_filter(&labels.filter, &[format.extension()])
                    .set_file_name(export::suggested_filename(format, &suggested_name))
                    .blocking_save_file()
                    .map(|file| file.into_path().map_err(|_| "storage".to_owned()))
                    .transpose()
            },
            |path| {
                app.dialog()
                    .message(format!(
                        "{}\n\n{}",
                        labels.overwrite_message,
                        path.display()
                    ))
                    .title(&labels.overwrite_title)
                    .parent(&window)
                    .kind(MessageDialogKind::Warning)
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        labels.overwrite.clone(),
                        labels.cancel.clone(),
                    ))
                    .blocking_show()
            },
        )?;
        if let Some(path) = &result {
            preference.remember_file(path);
        }
        Ok(result.map(|path| path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|_| "storage".to_owned())?
}
#[tauri::command]
fn studio_print(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|_| "print".to_owned())
}
#[tauri::command]
async fn open_external_url(url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || links::open_external_url(&url))
        .await
        .map_err(|_| "openUrl".to_owned())?
}
#[tauri::command]
async fn project_open_next(app: tauri::AppHandle) -> Result<Option<opening::Request>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<opening::Requests>().next())
        .await
        .map_err(|_| "storage".to_owned())?
}
#[tauri::command]
async fn project_open_ack(app: tauri::AppHandle, id: u64, opened: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(path) = app.state::<opening::Requests>().ack(id, opened)? {
            dialog_preference(&app).remember_file(&path);
        }
        Ok(())
    })
    .await
    .map_err(|_| "storage".to_owned())?
}
#[tauri::command]
async fn project_open_choose(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    title: String,
    filter: String,
    as_copy: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let preference = dialog_preference(&app);
        if let Some(files) = project_file_dialog(&app, &window, &preference)
            .set_title(title)
            .add_filter(filter, &["koxora"])
            .blocking_pick_files()
        {
            let paths = files
                .into_iter()
                .map(|file| file.into_path().map_err(|_| "storage".to_owned()))
                .collect::<Result<Vec<_>, _>>()?;
            app.state::<opening::Requests>()
                .enqueue_picked(paths, as_copy);
        }
        Ok(())
    })
    .await
    .map_err(|_| "storage".to_owned())?
}
fn focus(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
#[cfg(target_os = "linux")]
fn in_flatpak() -> bool {
    std::path::Path::new("/.flatpak-info").is_file()
}

#[cfg(target_os = "linux")]
fn configure_appimage_scanner() {
    // Preserve an explicit scanner override, including for host applications.
    if std::env::var_os("GST_PLUGIN_SCANNER_1_0").is_some() {
        return;
    }
    let (Some(app_dir), Ok(executable)) = (std::env::var_os("APPDIR"), std::env::current_exe())
    else {
        return;
    };
    let app_dir = std::path::Path::new(&app_dir);
    if executable.parent() == Some(app_dir.join("usr/bin").as_path()) {
        // AppRun sets the plugin path, but linuxdeploy flattens the multiarch
        // library directory GStreamer uses to locate its scanner.
        std::env::set_var(
            "GST_PLUGIN_SCANNER_1_0",
            app_dir.join("usr/lib/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
        );
    }
}

fn main() {
    // Configure the process environment before Tauri starts worker threads.
    #[cfg(target_os = "linux")]
    configure_appimage_scanner();
    let requests = opening::Requests::default();
    requests.arguments(
        std::env::args_os().skip(1),
        &std::env::current_dir().unwrap_or_default(),
    );
    let single_instance =
        tauri_plugin_single_instance::Builder::new().callback(|app, args, cwd| {
            app.state::<opening::Requests>().arguments(
                args.into_iter().skip(1).map(Into::into),
                std::path::Path::new(&cwd),
            );
            focus(app);
        });
    // Portal paths are private to the sandbox. Never forward them to a host installation.
    #[cfg(target_os = "linux")]
    let single_instance = if in_flatpak() {
        single_instance.dbus_id("app.koxora.studio.Flatpak")
    } else {
        single_instance
    };
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let package = app.package_info();
                window.set_title(&format!("{} v{}", package.name, package.version))?;
            }
            Ok(())
        })
        .manage(requests)
        .manage(ai_requests::Requests::default())
        .manage(desktop_update::DesktopUpdates::default())
        .plugin(single_instance.build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                window.state::<opening::Requests>().enqueue(paths.clone());
            }
        })
        .invoke_handler(tauri::generate_handler![
            ai_settings,
            ai_chat,
            ai_cancel,
            ai_models,
            ai_filter_models,
            ai_test,
            appimage_integration,
            storage_status,
            storage_keep,
            storage_open,
            storage_change,
            project_open_next,
            project_open_ack,
            project_open_choose,
            project_list,
            project_read,
            project_read_previous,
            project_write,
            project_transfer,
            project_remove,
            project_export,
            dataset_export,
            diagram_export,
            studio_print,
            open_external_url,
            desktop_update::desktop_update_status,
            desktop_update::desktop_update_check,
            desktop_update::desktop_update_install
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the desktop shell")
        .run(|app, event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &event {
                app.state::<opening::Requests>()
                    .enqueue(urls.iter().filter_map(|url| url.to_file_path().ok()));
                focus(app);
            }
            let _ = (app, event);
        });
}
