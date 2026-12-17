//! The picture the user puts in the middle of the Start panel, read from
//! where it is: the page shows it as is, transparency included.

use std::fs;
use std::path::Path;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;

use crate::backdrop::image_extension_from_signature;

/// Far above a screen-sized picture: past that, opening Start would stall.
const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

/// Where the header says whether a WebP or a PNG moves: long before its pixels.
const HEADER_BYTES: usize = 4096;
/// The flags of an extended WebP ("VP8X"), and the one for animation.
const WEBP_FLAGS_OFFSET: usize = 20;
const WEBP_ANIMATION_FLAG: u8 = 0x02;

/// The picture, ready for the page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartImage {
    /// A data URL.
    pub source: String,
    /// It moves: the page keeps it on screen only while the panel is open.
    pub animated: bool,
}

/// The formats a web page draws, recognised by content, never by name.
fn content_type(bytes: &[u8]) -> Option<&'static str> {
    match image_extension_from_signature(bytes)? {
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "jpg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn is_animated(content_type: &str, bytes: &[u8]) -> bool {
    let header = &bytes[..bytes.len().min(HEADER_BYTES)];
    match content_type {
        "image/gif" => true,
        "image/webp" => {
            header.get(12..16) == Some(b"VP8X".as_slice())
                && header.get(WEBP_FLAGS_OFFSET).is_some_and(|flags| flags & WEBP_ANIMATION_FLAG != 0)
        }
        // An animated PNG announces its frames ("acTL") before the first one.
        "image/png" => header.windows(4).any(|chunk| chunk == b"acTL"),
        _ => false,
    }
}

/// Blocking (a file read): call it off the main thread.
pub fn read(path: &Path) -> Result<StartImage, String> {
    let size = fs::metadata(path).map_err(|error| format!("Cannot find {}: {error}", path.display()))?.len();
    if size > MAX_IMAGE_BYTES {
        return Err(format!("{} is too large ({size} bytes)", path.display()));
    }
    let bytes = fs::read(path).map_err(|error| format!("Cannot read {}: {error}", path.display()))?;
    let content_type = content_type(&bytes).ok_or_else(|| format!("{} is not an image L8 can show", path.display()))?;
    let animated = is_animated(content_type, &bytes);
    Ok(StartImage { source: format!("data:{content_type};base64,{}", STANDARD.encode(bytes)), animated })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_images_are_read_whatever_their_name() {
        let path = std::env::temp_dir().join("l8-start-image-test.png");
        fs::write(&path, b"not an image at all").unwrap();
        assert!(read(&path).is_err());
        fs::write(&path, b"\x89PNG\r\n\x1a\nrest").unwrap();
        let image = read(&path).unwrap();
        assert!(image.source.starts_with("data:image/png;base64,") && !image.animated);
        let _ = fs::remove_file(&path);
        assert!(read(&path).is_err(), "a moved file is an error, not an empty picture");
    }

    #[test]
    fn pictures_that_move_are_told_apart() {
        assert!(is_animated("image/gif", b"GIF89a"));
        assert!(!is_animated("image/jpeg", b"\xFF\xD8\xFF"));
        assert!(is_animated("image/png", b"\x89PNG\r\n\x1a\n....IHDR....acTL"));
        assert!(is_animated("image/webp", b"RIFF\0\0\0\0WEBPVP8X\0\0\0\0\x12"));
        assert!(!is_animated("image/webp", b"RIFF\0\0\0\0WEBPVP8X\0\0\0\0\x10"), "transparency alone");
        assert!(!is_animated("image/webp", b"RIFF\0\0\0\0WEBPVP8 "));
    }
}
