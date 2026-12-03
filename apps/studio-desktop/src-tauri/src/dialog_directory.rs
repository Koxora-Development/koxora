use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

const FILE_NAME: &str = "file-dialog-directory-v1.json";
const MAX_PREFERENCE_BYTES: u64 = 256 * 1024;

pub struct Preference {
    config_dir: Option<PathBuf>,
    appimage_dir: Option<PathBuf>,
}

impl Preference {
    pub fn new(config_dir: Option<PathBuf>, appimage_dir: Option<PathBuf>) -> Self {
        Self {
            config_dir,
            appimage_dir: appimage_dir.filter(|path| path.is_absolute() && path.parent().is_some()),
        }
    }

    pub fn initial_dir(
        &self,
        documents: Option<PathBuf>,
        home: Option<PathBuf>,
    ) -> Option<PathBuf> {
        [self.config_dir.as_deref().and_then(read), documents, home]
            .into_iter()
            .flatten()
            .find(|path| self.is_usable(path))
    }

    pub fn remember_file(&self, file: &Path) {
        if let (Some(config_dir), Some(directory)) = (&self.config_dir, file.parent()) {
            if self.is_usable(directory) {
                // Preference storage is best effort. The file operation has already succeeded.
                let _ = write(config_dir, directory);
            }
        }
    }

    fn is_usable(&self, path: &Path) -> bool {
        if !path.is_absolute() {
            return false;
        }
        let Ok(resolved) = fs::canonicalize(path) else {
            return false;
        };
        if self.appimage_dir.as_ref().is_some_and(|appimage_dir| {
            path.starts_with(appimage_dir)
                || resolved.starts_with(
                    fs::canonicalize(appimage_dir)
                        .as_deref()
                        .unwrap_or(appimage_dir),
                )
        }) {
            return false;
        }
        // A trailing component also requires search permission on Unix.
        #[cfg(unix)]
        let resolved = resolved.join(".");
        fs::read_dir(resolved).is_ok()
    }
}

fn read(config_dir: &Path) -> Option<PathBuf> {
    let path = config_dir.join(FILE_NAME);
    let metadata = fs::symlink_metadata(&path).ok()?;
    if !metadata.is_file() || metadata.len() > MAX_PREFERENCE_BYTES {
        return None;
    }
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(MAX_PREFERENCE_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_PREFERENCE_BYTES {
        return None;
    }
    serde_json::from_slice::<OsString>(&bytes)
        .ok()
        .map(PathBuf::from)
}

fn write(config_dir: &Path, directory: &Path) -> io::Result<()> {
    fs::create_dir_all(config_dir)?;
    let mut temporary = tempfile::NamedTempFile::new_in(config_dir)?;
    // OsStr serialization preserves native names, including non-Unicode paths.
    serde_json::to_writer(&mut temporary, directory.as_os_str())?;
    temporary.as_file().sync_all()?;
    temporary.persist(config_dir.join(FILE_NAME))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_folder_is_shared_across_files_and_survives_restart() {
        let temp = tempfile::tempdir().unwrap();
        let config = temp.path().join("config");
        let first = temp.path().join("First folder");
        let second = temp.path().join("プラン B");
        fs::create_dir(&first).unwrap();
        fs::create_dir(&second).unwrap();

        let preference = Preference::new(Some(config.clone()), None);
        preference.remember_file(&first.join("plan.koxora"));
        assert_eq!(preference.initial_dir(None, None), Some(first));
        preference.remember_file(&second.join("plan.svg"));

        let restarted = Preference::new(Some(config), None);
        assert_eq!(restarted.initial_dir(None, None), Some(second));
    }

    #[test]
    fn stale_corrupt_and_appimage_folders_fall_back_to_documents_then_home() {
        let temp = tempfile::tempdir().unwrap();
        let config = temp.path().join("config");
        let mount = temp.path().join("appimage");
        let mounted_folder = mount.join("usr");
        let documents = temp.path().join("Documents");
        let other = temp.path().join("remembered");
        for folder in [&mounted_folder, &documents, &other] {
            fs::create_dir_all(folder).unwrap();
        }
        let home = temp.path().to_owned();
        let preference = Preference::new(Some(config.clone()), Some(mount));
        let initial_dir = || preference.initial_dir(Some(documents.clone()), Some(home.clone()));

        assert_eq!(initial_dir(), Some(documents.clone()));
        preference.remember_file(&other.join("page.png"));
        preference.remember_file(&mounted_folder.join("page.png"));
        assert_eq!(initial_dir(), Some(other.clone()));

        fs::remove_dir(&other).unwrap();
        assert_eq!(initial_dir(), Some(documents.clone()));

        write(&config, &mounted_folder).unwrap();
        assert_eq!(initial_dir(), Some(documents.clone()));
        assert_eq!(
            preference.initial_dir(Some(mounted_folder), Some(home.clone())),
            Some(home.clone())
        );

        fs::write(config.join(FILE_NAME), b"corrupt preference").unwrap();
        assert_eq!(initial_dir(), Some(documents.clone()));
        fs::remove_dir(&documents).unwrap();
        assert_eq!(initial_dir(), Some(home));
    }

    #[cfg(unix)]
    #[test]
    fn falls_back_when_the_remembered_directory_cannot_be_traversed() {
        use std::os::unix::fs::PermissionsExt;

        let temp = tempfile::tempdir().unwrap();
        let config = temp.path().join("config");
        let remembered = temp.path().join("remembered");
        let documents = temp.path().join("Documents");
        fs::create_dir(&remembered).unwrap();
        fs::create_dir(&documents).unwrap();
        let preference = Preference::new(Some(config), None);
        preference.remember_file(&remembered.join("page.svg"));

        fs::set_permissions(&remembered, fs::Permissions::from_mode(0o400)).unwrap();
        let can_traverse = fs::metadata(remembered.join(".")).is_ok();
        let initial = preference.initial_dir(Some(documents.clone()), None);
        fs::set_permissions(&remembered, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(
            initial,
            Some(if can_traverse { remembered } else { documents })
        );
    }

    #[cfg(unix)]
    #[test]
    fn preserves_non_unicode_preference_paths() {
        use std::os::unix::ffi::OsStringExt;

        let temp = tempfile::tempdir().unwrap();
        let directory = temp
            .path()
            .join(OsString::from_vec(b"folder-\xff".to_vec()));
        write(temp.path(), &directory).unwrap();
        assert_eq!(read(temp.path()), Some(directory));
    }

    #[cfg(unix)]
    #[test]
    fn excludes_aliases_of_the_appimage_mount() {
        use std::os::unix::fs::symlink;

        let temp = tempfile::tempdir().unwrap();
        let config = temp.path().join("config");
        let mount = temp.path().join("appimage");
        let alias = temp.path().join("alias");
        let valid = temp.path().join("Ordner 世界");
        fs::create_dir(&mount).unwrap();
        fs::create_dir(&valid).unwrap();
        symlink(&mount, &alias).unwrap();

        let preference = Preference::new(Some(config), Some(mount));
        preference.remember_file(&valid.join("project.koxora"));
        preference.remember_file(&alias.join("project.koxora"));
        assert_eq!(preference.initial_dir(None, None), Some(valid));
    }
}
