//! Global keyboard shortcuts.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_global_shortcut::{Builder, GlobalShortcutExt, Shortcut, ShortcutState};

use crate::desktop;
use crate::i18n::{tr_with, Text};
use crate::notch;
use crate::settings::{AppSettings, SettingsStore};

/// What a global shortcut does. Each action has its own, chosen in Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum HotkeyAction {
    Spotlight,
    DesktopWidgets,
}

impl HotkeyAction {
    const ALL: [HotkeyAction; 2] = [HotkeyAction::Spotlight, HotkeyAction::DesktopWidgets];

    fn run(self, app: &AppHandle) {
        match self {
            HotkeyAction::Spotlight => notch::toggle_from_hotkey(app),
            HotkeyAction::DesktopWidgets => desktop::toggle(app),
        }
    }

    /// The shortcut as written in the settings.
    fn accelerator(self, settings: &AppSettings) -> String {
        match self {
            HotkeyAction::Spotlight => settings.spotlight.hotkey.clone(),
            HotkeyAction::DesktopWidgets => settings.desktop.hotkey.clone(),
        }
    }
}

#[derive(Default)]
pub struct HotkeyState {
    shortcuts: Mutex<BTreeMap<HotkeyAction, Shortcut>>,
    errors: Mutex<BTreeMap<HotkeyAction, String>>,
    /// Released to a fullscreen app: still known, not held by Windows.
    suspended: AtomicBool,
}

impl HotkeyState {
    pub fn last_error(&self, action: HotkeyAction) -> Option<String> {
        self.errors.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).get(&action).cloned()
    }

    fn set_error(&self, action: HotkeyAction, error: Option<String>) {
        let mut errors = self.errors.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        match error {
            Some(error) => errors.insert(action, error),
            None => errors.remove(&action),
        };
    }

    fn shortcuts(&self) -> std::sync::MutexGuard<'_, BTreeMap<HotkeyAction, Shortcut>> {
        self.shortcuts.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn action_of(&self, shortcut: &Shortcut) -> Option<HotkeyAction> {
        self.shortcuts().iter().find(|(_, known)| known.id() == shortcut.id()).map(|(action, _)| *action)
    }

    /// Another action already uses this combination.
    fn is_taken(&self, action: HotkeyAction, shortcut: &Shortcut) -> bool {
        self.action_of(shortcut).is_some_and(|owner| owner != action)
    }
}

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let action = app.state::<HotkeyState>().action_of(shortcut);
            if let Some(action) = action {
                action.run(app);
            }
        })
        .build()
}

pub fn parse_accelerator(accelerator: &str) -> Result<Shortcut, String> {
    accelerator
        .parse::<Shortcut>()
        .map_err(|error| format!("'{accelerator}' is not a valid shortcut: {error}"))
}

/// Replaces an action's shortcut. On failure (usually another app already
/// owns the combination) the previous shortcut is restored.
pub fn register(app: &AppHandle, action: HotkeyAction, accelerator: &str) -> Result<(), String> {
    let state = app.state::<HotkeyState>();
    let language = app.state::<SettingsStore>().language();
    let refuse = |text: Text| {
        let message = tr_with(language, text, &[("shortcut", accelerator)]);
        state.set_error(action, Some(message.clone()));
        Err(message)
    };
    let next = match parse_accelerator(accelerator) {
        Ok(shortcut) => shortcut,
        Err(error) => {
            log::warn!("{error}");
            return refuse(Text::ErrorShortcutInvalid);
        }
    };
    if state.is_taken(action, &next) {
        log::warn!("{accelerator} already belongs to another action");
        return refuse(Text::ErrorShortcutInUse);
    }
    if state.suspended.load(Ordering::SeqCst) {
        // Windows gets it when the fullscreen app loses the focus.
        state.shortcuts().insert(action, next);
        state.set_error(action, None);
        log::info!("{action:?} shortcut set to {accelerator} (paused while a fullscreen app has the focus)");
        return Ok(());
    }
    let manager = app.global_shortcut();
    let previous = state.shortcuts().remove(&action);
    if let Some(previous) = previous {
        if let Err(error) = manager.unregister(previous) {
            log::warn!("Cannot release the previous shortcut: {error}");
        }
    }

    match manager.register(next) {
        Ok(()) => {
            state.shortcuts().insert(action, next);
            state.set_error(action, None);
            log::info!("{action:?} shortcut set to {accelerator}");
            Ok(())
        }
        Err(error) => {
            log::warn!("Cannot register {accelerator}: {error}");
            if let Some(previous) = previous {
                if manager.register(previous).is_ok() {
                    state.shortcuts().insert(action, previous);
                }
            }
            refuse(Text::ErrorShortcutInUse)
        }
    }
}

pub fn unregister(app: &AppHandle, action: HotkeyAction) {
    let state = app.state::<HotkeyState>();
    let previous = state.shortcuts().remove(&action);
    let held_by_windows = !state.suspended.load(Ordering::SeqCst);
    if let Some(previous) = previous.filter(|_| held_by_windows) {
        if let Err(error) = app.global_shortcut().unregister(previous) {
            log::warn!("Cannot release the {action:?} shortcut: {error}");
        }
    }
    state.set_error(action, None);
}

/// Hands the shortcuts to the focused fullscreen app (`true`), so the game
/// receives the keys, or takes them back (`false`). Settings keep showing them.
///
/// Never called with the `shortcuts` lock held: registering runs on the main
/// thread, whose shortcut handler takes that lock.
pub fn set_suspended(app: &AppHandle, suspended: bool) {
    let state = app.state::<HotkeyState>();
    if state.suspended.swap(suspended, Ordering::SeqCst) == suspended {
        return;
    }
    let manager = app.global_shortcut();
    for action in HotkeyAction::ALL {
        let known = state.shortcuts().get(&action).copied();
        let Some(shortcut) = known else { continue };
        if suspended {
            if let Err(error) = manager.unregister(shortcut) {
                log::warn!("Cannot release the {action:?} shortcut to the fullscreen app: {error}");
            }
            continue;
        }
        match manager.register(shortcut) {
            Ok(()) => state.set_error(action, None),
            Err(error) => {
                // Another app took the combination while it was released.
                log::warn!("Cannot take the {action:?} shortcut back: {error}");
                let store = app.state::<SettingsStore>();
                let accelerator = store.read(|settings| action.accelerator(settings));
                let message = tr_with(store.language(), Text::ErrorShortcutInUse, &[("shortcut", &accelerator)]);
                state.set_error(action, Some(message));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_actions_cannot_share_a_shortcut() {
        let state = HotkeyState::default();
        let search = parse_accelerator("Alt+Space").unwrap();
        state.shortcuts().insert(HotkeyAction::Spotlight, search);
        assert!(state.is_taken(HotkeyAction::DesktopWidgets, &search));
        assert!(!state.is_taken(HotkeyAction::Spotlight, &search), "its own one again");
        let widgets = parse_accelerator("Alt+Shift+Space").unwrap();
        assert!(!state.is_taken(HotkeyAction::DesktopWidgets, &widgets));
        assert_eq!(state.action_of(&search), Some(HotkeyAction::Spotlight));
    }

    #[test]
    fn parses_common_accelerators() {
        assert!(parse_accelerator("Alt+Space").is_ok());
        assert!(parse_accelerator("Ctrl+Shift+K").is_ok());
        assert!(parse_accelerator("Super+Alt+Space").is_ok());
        assert!(parse_accelerator("NotAKey+Q").is_err());
    }
}
