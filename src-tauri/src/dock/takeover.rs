//! Taking the Windows taskbar's place, and always giving it back: on
//! disable, on quit, on a panic, and at the next launch after a crash (a
//! marker file remembers what the taskbar looked like before).

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::json_file;
use crate::platform;

const MARKER_FILE_NAME: &str = "taskbar-takeover.json";

/// The user's taskbar before the dock took over.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedTaskbar {
    auto_hide: bool,
}

/// Some while the dock holds the taskbar. A static so the panic hook can
/// reach it without the app state.
static HELD: Mutex<Option<SavedTaskbar>> = Mutex::new(None);
/// The user's taskbar as first seen by this run. Turning the dock off and on
/// quickly can read the state before Explorer finished restoring it, and
/// would then remember auto-hide as the user's choice.
static FIRST_SEEN: Mutex<Option<SavedTaskbar>> = Mutex::new(None);

fn restore(saved: SavedTaskbar) {
    // The full shape first: Explorer lays the taskbar out again when its
    // state changes, and draws it from the start.
    platform::erase_primary_taskbar(false);
    platform::set_taskbar_auto_hide(saved.auto_hide);
}

/// What to give back later. Only the dock turns auto-hide on, so "on" right
/// now may be its own leftover: the state first seen by this run wins then.
fn remember_user_taskbar() -> SavedTaskbar {
    let now = SavedTaskbar { auto_hide: platform::taskbar_auto_hides() };
    let mut first_seen = FIRST_SEEN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let saved = match *first_seen {
        Some(first) if now.auto_hide => first,
        _ => now,
    };
    *first_seen = Some(saved);
    saved
}

fn held() -> std::sync::MutexGuard<'static, Option<SavedTaskbar>> {
    HELD.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub struct Takeover {
    marker: PathBuf,
}

impl Takeover {
    pub fn new(data_dir: PathBuf) -> Self {
        Self { marker: data_dir.join(MARKER_FILE_NAME) }
    }

    /// A previous run ended while holding the taskbar (crash, killed
    /// process): put the user's taskbar back before anything else.
    pub fn recover(&self) {
        let saved: Option<SavedTaskbar> = json_file::read_or_default(&self.marker);
        if let Some(saved) = saved {
            log::warn!("The dock held the taskbar when the app last stopped: giving it back");
            restore(saved);
            self.remove_marker();
        }
    }

    pub fn take(&self) {
        let mut held = held();
        if held.is_some() {
            return;
        }
        let saved = remember_user_taskbar();
        if let Err(error) = json_file::write_atomically(&self.marker, &Some(saved)) {
            // Still safe while the app runs: quit and panics restore it too.
            log::warn!("Cannot remember the taskbar's state: {error}");
        }
        *held = Some(saved);
        // Auto-hide gives the taskbar's strip back to the windows; the empty
        // region keeps it from ever being seen or sliding up.
        platform::set_taskbar_auto_hide(true);
        platform::erase_primary_taskbar(true);
        log::info!("Dock took over the taskbar");
    }

    pub fn give_back(&self) {
        let Some(saved) = held().take() else { return };
        restore(saved);
        self.remove_marker();
        log::info!("Taskbar given back");
    }

    pub fn is_held(&self) -> bool {
        held().is_some()
    }

    /// Explorer rebuilds its taskbar now and then (when it restarts, or when
    /// a setting changes): erase it again. True when it had to.
    pub fn enforce(&self) -> bool {
        if !self.is_held() || platform::primary_taskbar_handle() == 0 {
            return false;
        }
        let mut corrected = false;
        if !platform::taskbar_auto_hides() {
            platform::set_taskbar_auto_hide(true);
            corrected = true;
        }
        if !platform::primary_taskbar_erased() {
            platform::erase_primary_taskbar(true);
            corrected = true;
        }
        corrected
    }

    fn remove_marker(&self) {
        match fs::remove_file(&self.marker) {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => log::warn!("Cannot remove the taskbar marker: {error}"),
        }
    }
}

/// A panic must not leave the user without a taskbar (release builds abort
/// right after the hook, so nothing else would run).
pub fn install_panic_restore() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Ok(mut held) = HELD.try_lock() {
            if let Some(saved) = held.take() {
                restore(saved);
            }
        }
        previous(info);
    }));
}
