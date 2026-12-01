//! The status area's Bluetooth: the radio and the paired devices, pushed to
//! the page whenever Windows reports a change.

use tauri::{AppHandle, Emitter};

use super::WINDOW_LABEL;
use crate::platform::{self, BluetoothSnapshot};

pub mod events {
    /// The radio or a paired device changed (BluetoothSnapshot).
    pub const BLUETOOTH: &str = "status-area:bluetooth";
}

pub fn start(app: &AppHandle) {
    let handle = app.clone();
    let started = platform::watch_bluetooth(Box::new(move || {
        let snapshot = platform::bluetooth_snapshot();
        if let Err(error) = handle.emit_to(WINDOW_LABEL, events::BLUETOOTH, snapshot) {
            log::warn!("Cannot update Bluetooth: {error}");
        }
    }));
    if let Err(error) = started {
        log::info!("Bluetooth not followed: {error}");
    }
}

pub fn view() -> BluetoothSnapshot {
    platform::bluetooth_snapshot()
}

pub fn set(on: bool) -> Result<(), String> {
    platform::set_bluetooth(on)
}
