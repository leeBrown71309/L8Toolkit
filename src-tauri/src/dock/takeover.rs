//! Taking the Windows taskbar's place, and always giving it back: on
//! disable, on quit, on a panic, when the process is killed (a guard
//! process, see `run_guard_if_requested`), and at the next launch after a
//! crash (a marker file remembers what the taskbar looked like before).

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::json_file;
use crate::platform;

const MARKER_FILE_NAME: &str = "taskbar-takeover.json";

/// `<exe> --taskbar-guard <pid> <marker>`: waits for the app `pid` to end,
/// then gives the taskbar back if the marker says the app still held it.
const GUARD_ARGUMENT: &str = "--taskbar-guard";
/// `<exe> --taskbar-guard-launch <pid> <marker>`: starts the guard and exits
/// at once, so the guard has no living parent. The Task Manager's "End task"
/// and "End process tree" then never take it down along with the app.
const GUARD_LAUNCH_ARGUMENT: &str = "--taskbar-guard-launch";

/// One guard per run: it watches the process, not a takeover.
static GUARD_STARTED: AtomicBool = AtomicBool::new(false);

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

/// The dock also replaces the taskbars of the other monitors. A static, like
/// `HELD`, so the panic hook and the guard process reach it too (they give
/// those taskbars back whatever it says: only erased ones are touched).
static SECONDARY_WANTED: AtomicBool = AtomicBool::new(false);

fn restore(saved: SavedTaskbar) {
    // The full shape first: Explorer lays the taskbar out again when its
    // state changes, and draws it from the start.
    platform::erase_secondary_taskbars(false);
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
        start_guard(&self.marker);
        // Auto-hide gives the taskbar's strip back to the windows; the empty
        // region keeps it from ever being seen or sliding up.
        platform::set_taskbar_auto_hide(true);
        platform::erase_primary_taskbar(true);
        log::info!("Dock took over the taskbar");
    }

    /// The taskbars of the other monitors are erased too (a dock stands on
    /// each screen) or left to Explorer. Applies at once while the dock holds
    /// the taskbar, and is enforced by `enforce` afterwards.
    pub fn set_secondary(&self, wanted: bool) {
        SECONDARY_WANTED.store(wanted, Ordering::SeqCst);
        if self.is_held() {
            platform::erase_secondary_taskbars(wanted);
        }
    }

    pub fn give_back(&self) {
        SECONDARY_WANTED.store(false, Ordering::SeqCst);
        let Some(saved) = held().take() else { return };
        restore(saved);
        self.remove_marker();
        log::info!("Taskbar given back");
    }

    /// Someone to clean up after a crash, even when the dock is off.
    pub fn ensure_guard(&self) {
        start_guard(&self.marker);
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
        // A monitor plugged in meanwhile brings a taskbar of its own.
        if SECONDARY_WANTED.load(Ordering::SeqCst) && !platform::secondary_taskbars_erased() {
            platform::erase_secondary_taskbars(true);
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

/// What a guard invocation asks for, read from the command line.
#[derive(Debug, PartialEq, Eq)]
enum GuardRequest {
    /// Start the guard, detached, then exit.
    Launch { pid: u32, marker: PathBuf },
    /// Be the guard: wait for `pid`, then give the taskbar back if needed.
    Guard { pid: u32, marker: PathBuf },
}

fn guard_request(arguments: &[String]) -> Option<GuardRequest> {
    let [_, mode, pid, marker] = arguments else { return None };
    let pid = pid.parse().ok()?;
    let marker = PathBuf::from(marker);
    match mode.as_str() {
        GUARD_LAUNCH_ARGUMENT => Some(GuardRequest::Launch { pid, marker }),
        GUARD_ARGUMENT => Some(GuardRequest::Guard { pid, marker }),
        _ => None,
    }
}

/// Runs the guard instead of the app when the command line asks for it.
/// True when it did: the caller must then return without starting the app
/// (no window, no single-instance handover, no second tray icon).
pub fn run_guard_if_requested() -> bool {
    let arguments: Vec<String> = std::env::args().collect();
    match guard_request(&arguments) {
        None => false,
        Some(GuardRequest::Launch { pid, marker }) => {
            spawn_detached(&[GUARD_ARGUMENT, &pid.to_string(), &marker.to_string_lossy()]);
            true
        }
        Some(GuardRequest::Guard { pid, marker }) => {
            if platform::wait_for_process_exit(pid) {
                give_back_after_exit(&marker);
                // A window effect may have been under way.
                platform::recover_windows();
            }
            true
        }
    }
}

/// The app is gone. A graceful quit or turning the dock off removed the
/// marker; if it is still there, the app died holding the taskbar.
fn give_back_after_exit(marker: &Path) {
    let saved: Option<SavedTaskbar> = json_file::read_or_default(marker);
    if let Some(saved) = saved {
        restore(saved);
        let _ = fs::remove_file(marker);
    }
}

/// Starts this run's guard, once, through the launcher (see
/// GUARD_LAUNCH_ARGUMENT). Without one, the marker still gives the taskbar
/// back at the next launch.
fn start_guard(marker: &Path) {
    if GUARD_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let pid = std::process::id().to_string();
    if !spawn_detached(&[GUARD_LAUNCH_ARGUMENT, &pid, &marker.to_string_lossy()]) {
        GUARD_STARTED.store(false, Ordering::SeqCst);
    }
}

/// Runs this executable again with `arguments`, without a console, out of
/// the app's process group and, when Windows allows it, out of its job (a
/// job closed with the app, like `tauri dev`'s, would kill the guard too).
fn spawn_detached(arguments: &[&str]) -> bool {
    let executable = match std::env::current_exe() {
        Ok(executable) => executable,
        Err(error) => {
            log::warn!("Cannot find the app to start the taskbar guard: {error}");
            return false;
        }
    };
    let mut command = std::process::Command::new(executable);
    command.args(arguments);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB);
        if command.spawn().is_ok() {
            return true;
        }
        // A job that forbids breaking away refuses the whole start: stay in it.
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    match command.spawn() {
        Ok(_) => true,
        Err(error) => {
            log::warn!("Cannot start the taskbar guard: {error}");
            false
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

#[cfg(test)]
mod tests {
    use super::*;

    fn arguments(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_string()).collect()
    }

    #[test]
    fn reads_the_guard_and_its_launcher() {
        assert_eq!(
            guard_request(&arguments(&["app.exe", "--taskbar-guard", "42", r"C:\data\marker.json"])),
            Some(GuardRequest::Guard { pid: 42, marker: PathBuf::from(r"C:\data\marker.json") })
        );
        assert_eq!(
            guard_request(&arguments(&["app.exe", "--taskbar-guard-launch", "7", "marker.json"])),
            Some(GuardRequest::Launch { pid: 7, marker: PathBuf::from("marker.json") })
        );
    }

    #[test]
    fn leaves_every_other_launch_to_the_app() {
        assert_eq!(guard_request(&arguments(&["app.exe"])), None);
        assert_eq!(guard_request(&arguments(&["app.exe", "--toggle-search"])), None);
        assert_eq!(guard_request(&arguments(&["app.exe", "--taskbar-guard", "not-a-pid", "marker.json"])), None);
        assert_eq!(guard_request(&arguments(&["app.exe", "--taskbar-guard", "42"])), None);
        assert_eq!(guard_request(&arguments(&["app.exe", "--other", "42", "marker.json"])), None);
    }
}
