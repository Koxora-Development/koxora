fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "appimage_integration",
            "storage_status",
            "storage_keep",
            "storage_open",
            "storage_change",
            "project_open_next",
            "project_open_ack",
            "project_open_choose",
            "project_list",
            "project_read",
            "project_read_previous",
            "project_write",
            "project_remove",
            "project_export",
            "dataset_export",
            "diagram_export",
            "studio_print",
            "open_external_url",
            "desktop_update_status",
            "desktop_update_check",
            "desktop_update_install",
        ]),
    ))
    .expect("failed to build desktop permissions");
}
