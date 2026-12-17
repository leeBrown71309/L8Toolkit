//! The built-in screen's brightness shows in the notch when it changes (the
//! keyboard's brightness keys, Windows' slider), as the volume shows in the dock.
//!
//! Brightness keys are often handled by the laptop's firmware, out of any
//! app's reach: L8 cannot hold them back, so it follows the brightness itself.
//! Windows may still show its own bar next to the notch's.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::notch::{self, NOTCH_WINDOW_LABEL};
use crate::platform::{self, BrightnessWatch};
use crate::settings::SettingsStore;

/// The new brightness, for the notch's bar.
pub const BRIGHTNESS_EVENT: &str = "notch:brightness";
/// The notch stays this long after the last change (its bar fades a bit before).
const SHOWN_FOR: Duration = Duration::from_millis(1800);

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct BrightnessChange {
    /// Percent.
    level: u8,
}

#[derive(Default)]
pub struct BrightnessBarService {
    watch: Mutex<Option<BrightnessWatch>>,
}

/// Follows the brightness while the setting is on, and stops otherwise.
pub fn sync(app: &AppHandle) {
    let wanted = app.state::<SettingsStore>().read(|settings| settings.notch.brightness_bar);
    let service = app.state::<BrightnessBarService>();
    let mut watch = service.watch.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if !wanted {
        watch.take();
        return;
    }
    if watch.is_some() {
        return;
    }
    let handle = app.clone();
    match platform::watch_brightness(Box::new(move |level| show(&handle, level))) {
        Ok(started) => {
            log::info!("The notch shows the brightness");
            *watch = Some(started);
        }
        // A desktop PC: its screens have no brightness for Windows to report.
        Err(error) => log::info!("No brightness to follow: {error}"),
    }
}

fn show(app: &AppHandle, level: u8) {
    notch::hold_visible(app, SHOWN_FOR);
    if let Err(error) = app.emit_to(NOTCH_WINDOW_LABEL, BRIGHTNESS_EVENT, BrightnessChange { level }) {
        log::warn!("Cannot show the brightness in the notch: {error}");
    }
}
