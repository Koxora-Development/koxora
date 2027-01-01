//! Portable-file export is separate from internal project snapshots.
//! Only a path returned by the native dialog reaches this module.
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
const MAX_EXPORT: usize = 64 * 1024 * 1024;
const MAX_CSV_EXPORT: usize = 8 * 1024 * 1024;
const MAX_HTML_EXPORT: usize = 24 * 1024 * 1024;
const MAX_DRAWIO_REPORT: usize = 2 * 1024 * 1024;
const DRAWIO_REPORT_HEADER: &[u8] = b"Koxora Studio | draw.io | 1\n";
const UTF8_BOM: &[u8] = b"\xef\xbb\xbf";

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiagramFormat {
    Svg,
    Png,
    Jpeg,
    Pdf,
    Html,
    Mmd,
    Md,
    Dot,
    Json,
    PageJson,
    Sql,
    DrawioReport,
}

#[derive(Clone, Copy)]
pub enum Format {
    Project,
    Diagram(DiagramFormat),
    Csv,
}

impl Format {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Project => "koxora",
            Self::Diagram(DiagramFormat::Svg) => "svg",
            Self::Diagram(DiagramFormat::Png) => "png",
            Self::Diagram(DiagramFormat::Jpeg) => "jpg",
            Self::Diagram(DiagramFormat::Pdf) => "pdf",
            Self::Diagram(DiagramFormat::Html) => "html",
            Self::Diagram(DiagramFormat::Mmd) => "mmd",
            Self::Diagram(DiagramFormat::Md) => "md",
            Self::Diagram(DiagramFormat::Dot) => "dot",
            Self::Diagram(DiagramFormat::Sql) => "sql",
            Self::Diagram(DiagramFormat::DrawioReport) => "txt",
            Self::Diagram(DiagramFormat::Json | DiagramFormat::PageJson) => "json",
            Self::Csv => "csv",
        }
    }

    fn accepts(self, bytes: &[u8]) -> bool {
        bytes.len() <= MAX_EXPORT
            && match self {
                Self::Project => true,
                Self::Diagram(DiagramFormat::Svg) => has_svg_root(bytes),
                Self::Diagram(DiagramFormat::Png) => {
                    bytes.len() >= 45
                        && bytes.starts_with(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
                        && bytes.ends_with(b"\x00\x00\x00\x00IEND\xae\x42\x60\x82")
                }
                Self::Diagram(DiagramFormat::Jpeg) => has_jpeg_markers(bytes),
                Self::Diagram(DiagramFormat::Pdf) => has_pdf_markers(bytes),
                Self::Diagram(DiagramFormat::Html) => {
                    bytes.len() <= MAX_HTML_EXPORT && has_html_envelope(bytes)
                }
                Self::Diagram(DiagramFormat::DrawioReport) => {
                    bytes.len() <= MAX_DRAWIO_REPORT && has_drawio_report_envelope(bytes)
                }
                Self::Diagram(DiagramFormat::PageJson) => {
                    bytes.len() <= 2 * 1024 * 1024
                        && serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|page| {
                            page["pageId"].is_string()
                                && page["title"].is_string()
                                && page["layers"].is_array()
                                && page["shapes"].is_array()
                                && page["connections"].is_array()
                        })
                }
                Self::Diagram(format) => {
                    bytes.len() <= 256 * 1024
                        && !bytes.contains(&0)
                        && std::str::from_utf8(bytes).is_ok_and(|text| match format {
                            DiagramFormat::Mmd => {
                                text.starts_with("classDiagram\n  class ")
                                    || text.starts_with("erDiagram\n  ")
                                    || text.starts_with("gantt\n")
                                    || text.starts_with("sequenceDiagram\n  participant P0 as ")
                                    || text.starts_with("sequenceDiagram\n  actor P0 as ")
                            }
                            DiagramFormat::Md => text.starts_with("# "),
                            DiagramFormat::Sql => {
                                bytes.len() <= 128 * 1024
                                    && text.starts_with("CREATE TABLE \"")
                                    && text.ends_with("\n);\n")
                            }
                            DiagramFormat::Dot => {
                                text.starts_with("digraph Koxora {\n") && text.ends_with("}\n")
                            }
                            DiagramFormat::Json => serde_json::from_str::<serde_json::Value>(text)
                                .is_ok_and(|graph| {
                                    graph["version"] == 1
                                        && graph["nodes"].is_array()
                                        && graph["edges"].is_array()
                                }),
                            _ => false,
                        })
                }
                Self::Csv => {
                    bytes.len() <= MAX_CSV_EXPORT
                        && bytes.strip_prefix(UTF8_BOM).is_some_and(|text| {
                            !text.is_empty()
                                && !text.contains(&0)
                                && std::str::from_utf8(text).is_ok()
                        })
                }
            }
    }
}

fn has_drawio_report_envelope(bytes: &[u8]) -> bool {
    let Some(body) = bytes
        .strip_prefix(DRAWIO_REPORT_HEADER)
        .and_then(|body| body.strip_suffix(b"\n"))
        .and_then(|body| std::str::from_utf8(body).ok())
    else {
        return false;
    };
    // The writer escapes directional controls and uses LF for line breaks.
    !body.trim().is_empty()
        && !body.chars().any(|c| {
            (c.is_control() && c != '\n')
                || matches!(
                    c,
                    '\u{061c}' | '\u{200e}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
                )
        })
}

fn has_jpeg_markers(bytes: &[u8]) -> bool {
    let Some(segments) = bytes
        .strip_prefix(b"\xff\xd8")
        .and_then(|image| image.strip_suffix(b"\xff\xd9"))
    else {
        return false;
    };
    // A scan needs its two-byte marker, at least eight header bytes and image data.
    segments.starts_with(b"\xff")
        && segments
            .windows(11)
            .any(|scan| scan.starts_with(b"\xff\xda"))
}

fn has_pdf_markers(bytes: &[u8]) -> bool {
    // Check the export envelope without interpreting PDF objects or streams.
    let Some([major, b'.', minor, b'\r' | b'\n', rest @ ..]) = bytes.strip_prefix(b"%PDF-") else {
        return false;
    };
    if !matches!((*major, *minor), (b'1', b'0'..=b'7') | (b'2', b'0')) {
        return false;
    }

    let end = rest
        .strip_suffix(b"\r\n")
        .or_else(|| rest.strip_suffix(b"\n"))
        .or_else(|| rest.strip_suffix(b"\r"))
        .unwrap_or(rest);
    end.strip_suffix(b"%%EOF").is_some_and(|body| {
        matches!(body.last(), Some(b'\r' | b'\n'))
            && body.iter().any(|byte| !byte.is_ascii_whitespace())
    })
}

fn has_svg_root(bytes: &[u8]) -> bool {
    // The browser exporter creates SVG elements itself. This checks the wire
    // format before the native dialog, and does not reinterpret its markup.
    let Some(root) = std::str::from_utf8(bytes)
        .ok()
        .and_then(|xml| xml.strip_prefix("<svg"))
    else {
        return false;
    };
    if !root
        .as_bytes()
        .first()
        .is_some_and(|&byte| byte.is_ascii_whitespace() || matches!(byte, b'>' | b'/'))
    {
        return false;
    }
    root.ends_with("</svg>")
        || root
            .strip_suffix("/>")
            .is_some_and(|start| !start.contains('<'))
}

fn has_html_envelope(bytes: &[u8]) -> bool {
    // Validate the wire format before the native dialog without loading the HTML.
    if bytes.contains(&0) {
        return false;
    }
    std::str::from_utf8(bytes)
        .ok()
        .and_then(|document| document.strip_prefix("<!DOCTYPE html>"))
        .and_then(|document| document.trim_ascii_start().strip_prefix("<html"))
        .and_then(|root| root.strip_suffix("</html>"))
        .is_some_and(|root| {
            root.as_bytes()
                .first()
                .is_some_and(|byte| *byte == b'>' || byte.is_ascii_whitespace())
                && root.contains('>')
        })
}

fn storage<T>(result: std::io::Result<T>) -> Result<T, String> {
    result.map_err(|_| "storage".to_owned())
}

pub fn suggested_filename(format: Format, title: &str) -> String {
    let name: String = title
        .chars()
        .take(100)
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = name.trim().trim_matches('.');
    // A prefix also avoids Windows device names such as CON and NUL.
    let name = if name.is_empty() {
        match format {
            Format::Project => "project",
            Format::Diagram(_) => "diagram",
            Format::Csv => "dataset",
        }
    } else {
        name
    };
    format!("koxora-{name}.{}", format.extension())
}

fn destination(format: Format, mut path: PathBuf) -> Result<PathBuf, String> {
    if !path.is_absolute() || path.file_name().is_none() {
        return Err("storage".into());
    }
    // Check the normalized destination, not the dialog's pre-normalized name.
    path.set_extension(format.extension());
    Ok(path)
}

#[derive(PartialEq)]
struct Existing {
    bytes: Vec<u8>,
    modified: std::time::SystemTime,
}
fn snapshot(path: &Path) -> Result<Option<Existing>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("storage".into()),
    };
    // Do not follow a symlink, overwrite a directory, or read an unbounded file.
    if !metadata.is_file() || metadata.len() > MAX_EXPORT as u64 {
        return Err("storage".into());
    }
    let mut bytes = Vec::new();
    storage(File::open(path))?
        .take(MAX_EXPORT as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "storage")?;
    if bytes.len() > MAX_EXPORT {
        return Err("storage".into());
    }
    Ok(Some(Existing {
        bytes,
        modified: storage(metadata.modified())?,
    }))
}

pub fn save_as(
    format: Format,
    bytes: &[u8],
    choose: impl FnOnce() -> Result<Option<PathBuf>, String>,
    confirm: impl FnOnce(&Path) -> bool,
) -> Result<Option<PathBuf>, String> {
    if !format.accepts(bytes) {
        return Err("invalid".into());
    }
    let Some(chosen) = choose()? else {
        return Ok(None);
    };
    let path = destination(format, chosen)?;
    let original = snapshot(&path)?;
    if original.is_some() && !confirm(&path) {
        return Ok(None);
    }
    publish(&path, bytes, original)?;
    Ok(Some(path))
}

fn publish(path: &Path, bytes: &[u8], original: Option<Existing>) -> Result<(), String> {
    let parent = path.parent().ok_or("storage")?;
    // Random, exclusive, same-directory staging. Drop cleans up every failed write.
    let mut temporary = storage(tempfile::NamedTempFile::new_in(parent))?;
    storage(temporary.write_all(bytes))?;
    storage(temporary.as_file().sync_all())?;
    if snapshot(path)? != original {
        return Err("conflict".into());
    }
    if original.is_some() {
        // tempfile provides atomic replacement on Unix and Windows.
        temporary.persist(path).map_err(|_| "storage")?;
    } else {
        // A file created while the dialog was open must never be replaced.
        temporary.persist_noclobber(path).map_err(|error| {
            if error.error.kind() == std::io::ErrorKind::AlreadyExists {
                "conflict"
            } else {
                "storage"
            }
        })?;
    }
    #[cfg(unix)]
    storage(File::open(parent).and_then(|file| file.sync_all()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use Format::Project;

    const SVG: &[u8] =
        br#"<svg xmlns="http://www.w3.org/2000/svg"><rect width="2" height="2"/></svg>"#;
    const PNG: &[u8] = include_bytes!("../icons/icon.png");
    const CSV: &[u8] = b"\xef\xbb\xbfName,Count\r\n\"\xce\x94, south\",1\r\n";
    const REPORT: &[u8] = "Koxora Studio | draw.io | 1\nKöln\n東京\n".as_bytes();
    const HTML: &[u8] = b"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"></head>\
        <body><p>Diagram \xce\x94</p></body></html>";
    const PDF: &[u8] = b"%PDF-1.3\n%\xba\xdf\xac\xe0\n\
        1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
        2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n\
        3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n\
        xref\n0 4\n0000000000 65535 f \n0000000015 00000 n \n\
        0000000064 00000 n \n0000000121 00000 n \n\
        trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n192\n%%EOF";
    // One white pixel in a grayscale JFIF image.
    const JPEG: &[u8] = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\
        \x00\x01\x00\x00\xff\xdb\x00\x43\x00\x03\x02\x02\x02\x02\x02\x03\
        \x02\x02\x02\x03\x03\x03\x03\x04\x06\x04\x04\x04\x04\x04\x08\x06\
        \x06\x05\x06\x09\x08\x0a\x0a\x09\x08\x09\x09\x0a\x0c\x0f\x0c\x0a\
        \x0b\x0e\x0b\x09\x09\x0d\x11\x0d\x0e\x0f\x10\x10\x11\x10\x0a\x0c\
        \x12\x13\x12\x10\x13\x0f\x10\x10\x10\xff\xc0\x00\x0b\x08\x00\x01\
        \x00\x01\x01\x01\x11\x00\xff\xc4\x00\x14\x00\x01\x00\x00\x00\x00\
        \x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x09\xff\xc4\x00\x14\
        \x10\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\
        \x00\x00\xff\xda\x00\x08\x01\x01\x00\x00\x3f\x00\x54\xdf\xff\xd9";

    #[test]
    fn cancel_and_declined_overwrite_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            save_as(Project, b"data", || Ok(None), |_| panic!()),
            Ok(None)
        );
        let path = dir.path().join("existing.koxora");
        fs::write(&path, b"original").unwrap();
        assert_eq!(
            save_as(Project, b"new", || Ok(Some(path.clone())), |_| false),
            Ok(None)
        );
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn chosen_directory_extension_and_binary_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = include_bytes!("../../../../packages/project/fixtures/complete-v1.koxora");
        let chosen = dir.path().join("My project.other");
        let path = save_as(Project, bytes, || Ok(Some(chosen)), |_| panic!())
            .unwrap()
            .unwrap();
        assert_eq!(path, dir.path().join("My project.koxora"));
        assert_eq!(fs::read(path).unwrap(), bytes);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn normalized_existing_name_requires_confirmation_and_replaces_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("project.koxora");
        fs::write(&path, b"original").unwrap();
        save_as(
            Project,
            b"replacement",
            || Ok(Some(path.with_extension("txt"))),
            |actual| {
                assert_eq!(actual, path);
                assert_eq!(fs::read(actual).unwrap(), b"original");
                true
            },
        )
        .unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"replacement");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn external_change_during_confirmation_is_not_lost() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("project.koxora");
        fs::write(&path, b"original").unwrap();
        let result = save_as(
            Project,
            b"replacement",
            || Ok(Some(path.clone())),
            |actual| {
                fs::write(actual, b"external edit").unwrap();
                true
            },
        );
        assert_eq!(result, Err("conflict".into()));
        assert_eq!(fs::read(&path).unwrap(), b"external edit");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn new_file_race_never_overwrites_and_cleans_staging() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("project.koxora");
        fs::write(&path, b"other writer").unwrap();
        assert_eq!(publish(&path, b"replacement", None), Err("conflict".into()));
        assert_eq!(fs::read(&path).unwrap(), b"other writer");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn storage_failures_and_invalid_destinations_are_explicit() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing/project.koxora");
        assert_eq!(
            save_as(Project, b"data", || Ok(Some(missing.clone())), |_| true),
            Err("storage".into())
        );
        assert!(!missing.exists());
        let directory = dir.path().join("directory.koxora");
        fs::create_dir(&directory).unwrap();
        assert_eq!(
            save_as(Project, b"data", || Ok(Some(directory.clone())), |_| true),
            Err("storage".into())
        );
        assert!(directory.is_dir());
        assert!(destination(Project, PathBuf::from("relative.koxora")).is_err());
        assert_eq!(
            save_as(Project, b"data", || Err("storage".into()), |_| true),
            Err("storage".into())
        );
    }
    #[cfg(unix)]
    #[test]
    fn symbolic_link_is_rejected_without_changing_its_target() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("target");
        let link = dir.path().join("link.koxora");
        fs::write(&target, b"untouched").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert_eq!(
            save_as(Project, b"data", || Ok(Some(link)), |_| panic!()),
            Err("storage".into())
        );
        assert_eq!(fs::read(target).unwrap(), b"untouched");
    }
    #[test]
    fn title_is_only_a_safe_suggested_name() {
        assert_eq!(
            suggested_filename(Project, "Roadmap"),
            "koxora-Roadmap.koxora"
        );
        assert_eq!(
            suggested_filename(Project, "../CON:\n"),
            "koxora-_CON__.koxora"
        );
        assert_eq!(suggested_filename(Project, "..."), "koxora-project.koxora");
    }
    #[test]
    fn only_supported_diagram_formats_and_matching_bytes_reach_the_dialog() {
        assert_eq!(
            serde_json::from_str::<DiagramFormat>(r#""svg""#).unwrap(),
            DiagramFormat::Svg
        );
        assert_eq!(
            serde_json::from_str::<DiagramFormat>(r#""png""#).unwrap(),
            DiagramFormat::Png
        );
        assert_eq!(
            serde_json::from_str::<DiagramFormat>(r#""jpeg""#).unwrap(),
            DiagramFormat::Jpeg
        );
        assert_eq!(
            serde_json::from_str::<DiagramFormat>(r#""pdf""#).unwrap(),
            DiagramFormat::Pdf
        );
        assert_eq!(
            serde_json::from_str::<DiagramFormat>(r#""html""#).unwrap(),
            DiagramFormat::Html
        );
        for format in [
            r#""gif""#,
            r#""jpg""#,
            r#""koxora""#,
            r#""/tmp/sample.svg""#,
        ] {
            assert!(serde_json::from_str::<DiagramFormat>(format).is_err());
        }
        let svg = Format::Diagram(DiagramFormat::Svg);
        let png = Format::Diagram(DiagramFormat::Png);
        let jpeg = Format::Diagram(DiagramFormat::Jpeg);
        assert!(svg.accepts(br#"<svg xmlns="http://www.w3.org/2000/svg"/>"#));
        for (format, bytes) in [
            (svg, &b""[..]),
            (svg, PNG),
            (svg, &b"<svg-prefix/>"[..]),
            (png, SVG),
            (png, &PNG[..8]),
            (jpeg, PNG),
            (jpeg, &JPEG[2..]),
            (jpeg, &JPEG[..JPEG.len() - 2]),
            (jpeg, &b"\xff\xd8\xff\xda\xff\xd9"[..]),
        ] {
            assert_eq!(
                save_as(format, bytes, || panic!(), |_| panic!()),
                Err("invalid".into())
            );
        }
    }
    #[test]
    fn pdf_requires_supported_header_and_terminal_eof_line() {
        let format = Format::Diagram(DiagramFormat::Pdf);
        for header in [b"%PDF-1.0", b"%PDF-1.3", b"%PDF-1.7", b"%PDF-2.0"] {
            for newline in [&b""[..], &b"\n"[..], &b"\r\n"[..], &b"\r"[..]] {
                let bytes = [&header[..], &PDF[header.len()..], newline].concat();
                assert!(format.accepts(&bytes));
            }
        }
        for bytes in [
            PNG,
            SVG,
            &PDF[..PDF.len() - 1],
            &b"%PDF-1.3\n%%EOF"[..],
            &b"%PDF-1.3\n \n%%EOF"[..],
            &b"%PDF-1.8\nbody\n%%EOF"[..],
            &b"%PDF-2.1\nbody\n%%EOF"[..],
            &b"%PDF-1.30\nbody\n%%EOF"[..],
            &b"%PDF-1.3 body\n%%EOF"[..],
            &b"%PDF-1.3\nbody%%EOF"[..],
            &b"%PDF-1.3\nbody\n%%EOF\nextra"[..],
        ] {
            assert_eq!(
                save_as(format, bytes, || panic!(), |_| panic!()),
                Err("invalid".into())
            );
        }
    }

    #[test]
    fn pdf_uses_the_portable_export_size_limit() {
        let format = Format::Diagram(DiagramFormat::Pdf);
        let trailer = b"\n%%EOF";
        let mut bytes = Vec::with_capacity(MAX_EXPORT + 1);
        bytes.extend_from_slice(b"%PDF-1.3\n");
        bytes.resize(MAX_EXPORT - trailer.len(), b'x');
        bytes.extend_from_slice(trailer);
        assert!(format.accepts(&bytes));
        bytes.push(b'\n');
        assert_eq!(
            save_as(format, &bytes, || panic!(), |_| panic!()),
            Err("invalid".into())
        );
    }

    #[test]
    fn html_requires_a_utf8_document_within_the_export_size_limit() {
        let format = Format::Diagram(DiagramFormat::Html);
        assert!(format.accepts(HTML));
        assert!(format.accepts(b"<!DOCTYPE html>\n<html><body></body></html>"));
        for bytes in [
            &b""[..],
            SVG,
            PDF,
            &HTML[..HTML.len() - 1],
            &b"<html><body></body></html>"[..],
            &b"<!DOCTYPE html><html-prefix>text</html>"[..],
            &b"<!DOCTYPE html><html </html>"[..],
            &b"<!DOCTYPE html><html>\0</html>"[..],
            &b"<!DOCTYPE html><html>\xff</html>"[..],
            &b"<!DOCTYPE html><html></html>extra"[..],
        ] {
            assert_eq!(
                save_as(format, bytes, || panic!(), |_| panic!()),
                Err("invalid".into())
            );
        }

        let header = b"<!DOCTYPE html><html>";
        let trailer = b"</html>";
        let mut bytes = vec![b'x'; MAX_HTML_EXPORT + 1];
        bytes[..header.len()].copy_from_slice(header);
        bytes[MAX_HTML_EXPORT + 1 - trailer.len()..].copy_from_slice(trailer);
        assert_eq!(
            save_as(format, &bytes, || panic!(), |_| panic!()),
            Err("invalid".into())
        );
        bytes.remove(header.len());
        assert!(format.accepts(&bytes));
    }

    #[test]
    fn diagram_formats_use_their_own_suggested_and_normalized_names() {
        let dir = tempfile::tempdir().unwrap();
        for (kind, extension, bytes) in [
            (DiagramFormat::Svg, "svg", SVG),
            (DiagramFormat::Png, "png", PNG),
            (DiagramFormat::Jpeg, "jpg", JPEG),
            (DiagramFormat::Pdf, "pdf", PDF),
            (DiagramFormat::Html, "html", HTML),
            (DiagramFormat::DrawioReport, "txt", REPORT),
        ] {
            let format = Format::Diagram(kind);
            assert_eq!(
                suggested_filename(format, "Roadmap"),
                format!("koxora-Roadmap.{extension}")
            );
            assert_eq!(
                suggested_filename(format, "..."),
                format!("koxora-diagram.{extension}")
            );
            let destination = dir.path().join(format!("Roadmap.{extension}"));
            let chosen = dir.path().join("Roadmap.other");
            assert_eq!(save_as(format, bytes, || Ok(None), |_| panic!()), Ok(None));
            assert!(!destination.exists());
            assert_eq!(
                save_as(format, bytes, || Ok(Some(chosen)), |_| panic!()).unwrap(),
                Some(destination.clone())
            );
            assert_eq!(fs::read(destination).unwrap(), bytes);
        }
    }
    #[test]
    fn diagram_overwrite_is_confirmed_at_the_normalized_destination() {
        for (kind, extension, alternate_extension, bytes) in [
            (DiagramFormat::Svg, "svg", "png", SVG),
            (DiagramFormat::Jpeg, "jpg", "jpeg", JPEG),
            (DiagramFormat::Pdf, "pdf", "svg", PDF),
            (DiagramFormat::Html, "html", "svg", HTML),
            (DiagramFormat::DrawioReport, "txt", "drawio", REPORT),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("Roadmap").with_extension(extension);
            fs::write(&path, b"original").unwrap();
            let format = Format::Diagram(kind);
            let result = save_as(
                format,
                bytes,
                || Ok(Some(path.with_extension(alternate_extension))),
                |actual| {
                    assert_eq!(actual, path);
                    false
                },
            );
            assert_eq!(result, Ok(None));
            assert_eq!(fs::read(&path).unwrap(), b"original");
            assert_eq!(
                save_as(format, bytes, || Ok(Some(path.clone())), |_| true).unwrap(),
                Some(path.clone())
            );
            assert_eq!(fs::read(&path).unwrap(), bytes);
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        }
    }

    #[test]
    fn drawio_report_checks_the_text_envelope_and_byte_limit_before_the_dialog() {
        let kind: DiagramFormat = serde_json::from_str(r#""drawioreport""#).unwrap();
        assert_eq!(kind, DiagramFormat::DrawioReport);
        assert!(serde_json::from_str::<DiagramFormat>(r#""txt""#).is_err());
        let format = Format::Diagram(kind);
        assert!(format.accepts(REPORT));
        for bytes in [
            &b"unrelated text\n"[..],
            b"Koxora Studio | draw.io | 2\nPage\n",
            DRAWIO_REPORT_HEADER,
            &REPORT[..REPORT.len() - 1],
            b"Koxora Studio | draw.io | 1\n \n\n",
            b"Koxora Studio | draw.io | 1\nbad\xff\n",
        ] {
            assert_eq!(
                save_as(format, bytes, || panic!(), |_| panic!()),
                Err("invalid".into())
            );
        }
        for control in [
            '\0', '\t', '\r', '\u{1b}', '\u{7f}', '\u{85}', '\u{061c}', '\u{200e}', '\u{200f}',
            '\u{2028}', '\u{2029}', '\u{202a}', '\u{202e}', '\u{2066}', '\u{2069}',
        ] {
            assert!(
                !format.accepts(format!("Koxora Studio | draw.io | 1\nA{control}B\n").as_bytes())
            );
        }
        let mut bytes = REPORT.to_vec();
        bytes.resize(MAX_DRAWIO_REPORT - 1, b'x');
        bytes.push(b'\n');
        assert!(format.accepts(&bytes));
        bytes.push(b'\n');
        assert!(!format.accepts(&bytes));
    }

    #[test]
    fn page_json_has_a_separate_budget_and_never_accepts_structure_exports() {
        let kind: DiagramFormat = serde_json::from_str(r#""pagejson""#).unwrap();
        let format = Format::Diagram(kind);
        assert_eq!(format.extension(), "json");
        let mut page =
            br#"{"pageId":"p","title":"A","layers":[],"shapes":[],"connections":[]}"#.to_vec();
        assert!(!Format::Diagram(DiagramFormat::Json).accepts(&page));
        assert!(!format.accepts(br#"{"version":1,"nodes":[],"edges":[]}"#));
        assert!(!format.accepts(b"{}"));
        page.resize(2 * 1024 * 1024, b' ');
        assert!(format.accepts(&page));
        page.push(b' ');
        assert!(!format.accepts(&page));
    }

    #[test]
    fn text_diagrams_require_their_own_bounded_utf8_envelope() {
        for (kind, extension, content) in [
            (DiagramFormat::Md, "md", "# Root\n"),
            (
                DiagramFormat::Sql,
                "sql",
                "CREATE TABLE \"x\" (\n  \"id\" INTEGER\n);\n",
            ),
            (DiagramFormat::Mmd, "mmd", "classDiagram\n  class Account\n"),
            (
                DiagramFormat::Mmd,
                "mmd",
                "gantt\nTask :a, 2027-01-01, 2d\n",
            ),
            (DiagramFormat::Mmd, "mmd", "erDiagram\n  USER\n"),
            (
                DiagramFormat::Mmd,
                "mmd",
                "sequenceDiagram\n  actor P0 as Teacher\n  participant P1 as Lab\n  P0->>P1: Book\n",
            ),
            (
                DiagramFormat::Mmd,
                "mmd",
                "sequenceDiagram\n  participant P0 as Lab\n  participant P1 as Calendar\n  P0-)P1: Book\n",
            ),
            (DiagramFormat::Dot, "dot", "digraph Koxora {\n n1;\n}\n"),
            (
                DiagramFormat::Json,
                "json",
                r#"{"version":1,"nodes":[],"edges":[]}"#,
            ),
        ] {
            let format = Format::Diagram(kind);
            assert_eq!(format.extension(), extension);
            assert!(format.accepts(content.as_bytes()));
            assert!(!format.accepts(b"not a diagram"));
            assert!(!format.accepts(&[content.as_bytes(), b"\0"].concat()));
            assert!(!format.accepts(&[content.as_bytes(), b"\xff"].concat()));
            let mut large = content.as_bytes().to_vec();
            large.resize(256 * 1024 + 1, b' ');
            assert!(!format.accepts(&large));
            let dir = tempfile::tempdir().unwrap();
            let chosen = dir.path().join("diagram.exe");
            let path = save_as(
                format,
                content.as_bytes(),
                || Ok(Some(chosen)),
                |_| panic!(),
            )
            .unwrap()
            .unwrap();
            assert_eq!(path, dir.path().join(format!("diagram.{extension}")));
            assert_eq!(fs::read(path).unwrap(), content.as_bytes());
        }
    }

    #[test]
    fn csv_rejects_malformed_or_oversized_bytes_before_the_dialog() {
        for bytes in [
            &b""[..],
            UTF8_BOM,
            &CSV[UTF8_BOM.len()..],
            &b"\xef\xbb\xbfName\r\n\xff\r\n"[..],
            &b"\xef\xbb\xbfName\r\n\0\r\n"[..],
        ] {
            assert_eq!(
                save_as(Format::Csv, bytes, || panic!(), |_| panic!()),
                Err("invalid".into())
            );
        }
        let mut bytes = vec![b'a'; MAX_CSV_EXPORT];
        bytes[..UTF8_BOM.len()].copy_from_slice(UTF8_BOM);
        assert!(Format::Csv.accepts(&bytes));
        bytes.push(b'a');
        assert_eq!(
            save_as(Format::Csv, &bytes, || panic!(), |_| panic!()),
            Err("invalid".into())
        );
    }

    #[test]
    fn csv_normalizes_filename_and_writes_original_bytes_after_confirmation() {
        assert_eq!(
            suggested_filename(Format::Csv, "Metrics"),
            "koxora-Metrics.csv"
        );
        assert_eq!(suggested_filename(Format::Csv, "..."), "koxora-dataset.csv");
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Metrics.csv");
        assert_eq!(
            save_as(Format::Csv, CSV, || Ok(None), |_| panic!()),
            Ok(None)
        );
        assert!(!path.exists());
        fs::write(&path, b"original").unwrap();
        let chosen = path.with_extension("txt");
        assert_eq!(
            save_as(
                Format::Csv,
                CSV,
                || Ok(Some(chosen.clone())),
                |actual| {
                    assert_eq!(actual, path);
                    false
                }
            ),
            Ok(None)
        );
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert_eq!(
            save_as(Format::Csv, CSV, || Ok(Some(chosen.clone())), |_| true),
            Ok(Some(path.clone()))
        );
        assert_eq!(fs::read(path).unwrap(), CSV);
        assert!(!chosen.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
