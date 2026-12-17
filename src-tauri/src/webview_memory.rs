//! Hidden pages give their memory back.
//!
//! Each window is a page of its own, and a page out of sight still holds its
//! caches. Hiding a window only hides it from Windows: WebView2 is not told,
//! keeps its drawing in graphics memory and its page drawing frames. So a
//! window hidden for a while also hides its webview (the drawing is let go,
//! animation frames stop) and asks it to keep as little as it can (its memory
//! usage target); both go back to normal as it shows again. The page keeps
//! running, and events still reach it.
//!
//! Not at once: the dock's popover hides after every label and menu, and
//! trimming then would only cost time at the next one. Every way these
//! windows show goes through [`wake`] first, or they would show empty.

use std::collections::HashMap;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::WebviewWindow;

/// The switches of the WebView2 engine behind every window, for less memory:
/// - one page process for all the windows (`--process-per-site`: they are one
///   site), not one each: the code, fonts and caches they share are loaded once;
/// - the network service in the engine's own process, not one more;
/// - V8 keeping its heaps small rather than its code fastest;
/// - wry's own defaults kept: no mini menu nor SmartScreen, sound without a click first.
///
/// Every window must be given the same, or WebView2 refuses to create the
/// ones that differ: the notch's, in `tauri.conf.json`, is checked by a test.
pub const BROWSER_ARGUMENTS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
--autoplay-policy=no-user-gesture-required --enable-features=NetworkServiceInProcess2 \
--process-per-site --js-flags=--optimize-for-size";

/// Hidden this long, a page is asked to keep less.
const IDLE: Duration = Duration::from_secs(20);

#[derive(Default)]
struct Entry {
    /// When it may be asked; none: it shows, or it was asked already.
    due: Option<Instant>,
    /// Keeping as little as it can right now.
    low: bool,
    /// A thread waits for `due`.
    waiting: bool,
}

static ENTRIES: Mutex<Option<HashMap<String, Entry>>> = Mutex::new(None);

fn with_entry<T>(label: &str, change: impl FnOnce(&mut Entry) -> T) -> T {
    let mut entries = ENTRIES.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    change(entries.get_or_insert_with(HashMap::new).entry(label.to_string()).or_default())
}

/// The window was just hidden: once it has stayed so for a while, its page keeps less.
pub fn rest_when_idle(window: &WebviewWindow) {
    let start = with_entry(window.label(), |entry| {
        entry.due = Some(Instant::now() + IDLE);
        !std::mem::replace(&mut entry.waiting, true)
    });
    if !start {
        return;
    }
    let label = window.label().to_string();
    let window = window.clone();
    let spawned = thread::Builder::new().name("webview-memory".into()).spawn(move || loop {
        let wait = with_entry(window.label(), |entry| match entry.due {
            Some(due) if due > Instant::now() => Some(due - Instant::now()),
            due => {
                entry.waiting = false;
                entry.due = None;
                // Shown again meanwhile, or asked already: nothing to do.
                let asked = due.is_some() && !entry.low && !window.is_visible().unwrap_or(true);
                entry.low |= asked;
                if asked {
                    set_resting(&window, true);
                }
                None
            }
        });
        match wait {
            Some(wait) => thread::sleep(wait),
            None => return,
        }
    });
    if let Err(error) = spawned {
        log::debug!("Cannot wait to trim a hidden page: {error}");
        with_entry(&label, |entry| entry.waiting = false);
    }
}

/// The window is about to show: its page works at full speed again.
pub fn wake(window: &WebviewWindow) {
    let was_low = with_entry(window.label(), |entry| {
        entry.due = None;
        std::mem::replace(&mut entry.low, false)
    });
    if was_low {
        set_resting(window, false);
    }
}

#[cfg(windows)]
fn set_resting(window: &WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let label = window.label().to_string();
    let applied = window.with_webview(move |webview| {
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let controller = webview.controller();
        // SAFETY: COM calls on the webview's own (main) thread, where this closure runs.
        if let Err(error) = unsafe { controller.SetIsVisible(!low) } {
            log::debug!("Cannot {} the {label} webview: {error}", if low { "hide" } else { "show" });
        }
        // SAFETY: as above.
        let set = unsafe {
            controller
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_19>())
                .and_then(|core| core.SetMemoryUsageTargetLevel(level))
        };
        match set {
            Ok(()) => log::debug!("The {label} page keeps {} memory", if low { "little" } else { "what it needs" }),
            // An older WebView2 runtime: it simply keeps its memory.
            Err(error) => log::debug!("The {label} page cannot change its memory target: {error}"),
        }
    });
    if let Err(error) = applied {
        log::debug!("Cannot reach a page to change its memory target: {error}");
    }
}

#[cfg(not(windows))]
fn set_resting(_window: &WebviewWindow, _low: bool) {}

#[cfg(test)]
mod tests {
    use super::BROWSER_ARGUMENTS;

    #[test]
    fn the_notch_starts_the_engine_with_the_same_switches_as_every_other_window() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json parses");
        let windows = config["app"]["windows"].as_array().expect("windows are listed");
        assert!(!windows.is_empty());
        for window in windows {
            assert_eq!(window["additionalBrowserArgs"].as_str(), Some(BROWSER_ARGUMENTS), "{}", window["label"]);
        }
    }
}
