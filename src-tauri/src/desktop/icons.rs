//! Hides Explorer's desktop icons while the widgets replace them.
//!
//! Only icons this app hid are ever given back: someone who already works
//! without them must not find them again after turning the widgets off. A
//! marker file remembers it across a crash.

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Mutex;

use crate::json_file;
use crate::platform;

pub struct IconsCover {
    marker: PathBuf,
    /// Serializes changes: the settings and the exit may ask at the same time.
    lock: Mutex<()>,
}

impl IconsCover {
    pub fn new(marker: PathBuf) -> Self {
        Self { marker, lock: Mutex::new(()) }
    }

    /// Hides the icons (`true`), or gives back those this app hid.
    pub fn apply(&self, hidden: bool) {
        let _guard = self.lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let outcome = if hidden { self.hide() } else { self.give_back() };
        if let Err(error) = outcome {
            log::warn!("Cannot change the desktop icons: {error}");
        }
    }

    fn hide(&self) -> Result<(), String> {
        if platform::desktop_icons_visible() != Some(true) {
            return Ok(());
        }
        // The marker first: a crash in between gives back icons still shown,
        // which does nothing, rather than forgetting hidden ones.
        json_file::write_atomically(&self.marker, &true)?;
        platform::set_desktop_icons_visible(false)
    }

    fn give_back(&self) -> Result<(), String> {
        if !self.marker.exists() {
            return Ok(());
        }
        platform::set_desktop_icons_visible(true)?;
        match fs::remove_file(&self.marker) {
            Err(error) if error.kind() != ErrorKind::NotFound => Err(format!("cannot remove the marker: {error}")),
            _ => Ok(()),
        }
    }
}
