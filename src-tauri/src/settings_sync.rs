//! Applies a settings change to the running app (shortcut, startup, notch,
//! index) and broadcasts the new state to every window.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::appearance;
use crate::audio::{self, AudioVisualizer};
use crate::desktop;
use crate::dock;
use crate::fullscreen_pause;
use crate::hotkey::{self, HotkeyAction};
use crate::i18n::Language;
use crate::indexer;
use crate::notch;
use crate::platform;
use crate::quick_accent::QuickAccentService;
use crate::recents;
use crate::settings::{AppSettings, SettingsStore};
use crate::status::{self, AppStatus};
use crate::status_area;
use crate::timer;
use crate::tray;
use crate::window_effects;

pub const SETTINGS_CHANGED_EVENT: &str = "settings:changed";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsSnapshot {
    pub settings: AppSettings,
    pub status: AppStatus,
    /// Windows accent color, used when the accent is set to "system".
    pub system_accent_color: Option<String>,
    /// Language actually used ("system" resolved against Windows).
    pub effective_language: Language,
}

pub fn snapshot(app: &AppHandle) -> SettingsSnapshot {
    let store = app.state::<SettingsStore>();
    SettingsSnapshot {
        settings: store.get(),
        status: status::current(app),
        system_accent_color: platform::system_accent_color(),
        effective_language: store.language(),
    }
}

/// Applies the startup state once, right after launch.
pub fn apply_on_startup(app: &AppHandle) {
    let settings = app.state::<SettingsStore>().get();
    if settings.spotlight.enabled {
        // A failure is recorded in the hotkey state and shown in Settings.
        let _ = hotkey::register(app, HotkeyAction::Spotlight, &settings.spotlight.hotkey);
    }
    if settings.desktop.enabled {
        let _ = hotkey::register(app, HotkeyAction::DesktopWidgets, &settings.desktop.hotkey);
    }
    spawn_autostart_sync(app, settings.launch_at_startup);
    appearance::apply(app);
    app.state::<QuickAccentService>().configure(app, &settings.quick_accent);
}

/// Apart from the startup: right after a sign-in the Task Scheduler is busy
/// and may take its time to answer.
fn spawn_autostart_sync(app: &AppHandle, enabled: bool) {
    let app = app.clone();
    let spawned = std::thread::Builder::new().name("autostart-sync".into()).spawn(move || {
        if let Err(error) = crate::autostart::sync(&app, enabled) {
            log::warn!("{error}");
        }
    });
    if let Err(error) = spawned {
        log::warn!("Cannot check launch at startup: {error}");
    }
}

pub fn apply(app: &AppHandle, requested: AppSettings) -> Result<SettingsSnapshot, String> {
    let store = app.state::<SettingsStore>();
    let previous = store.get();
    let mut next = requested;
    next.spotlight.hotkey = next.spotlight.hotkey.trim().to_string();
    next.desktop.hotkey = next.desktop.hotkey.trim().to_string();
    next.timer = next.timer.sanitized();
    next.recents = next.recents.sanitized();
    next.displays = next.displays.sanitized();
    next.dock = next.dock.sanitized();
    next.status_area = next.status_area.sanitized();

    let spotlight = (previous.spotlight.enabled, previous.spotlight.hotkey.as_str());
    apply_shortcut(app, HotkeyAction::Spotlight, spotlight, next.spotlight.enabled, &mut next.spotlight.hotkey);
    let widgets = (previous.desktop.enabled, previous.desktop.hotkey.as_str());
    apply_shortcut(app, HotkeyAction::DesktopWidgets, widgets, next.desktop.enabled, &mut next.desktop.hotkey);

    if next.launch_at_startup != previous.launch_at_startup {
        if let Err(error) = crate::autostart::sync(app, next.launch_at_startup) {
            next.launch_at_startup = previous.launch_at_startup;
            return Err(error);
        }
    }

    store.replace(next.clone())?;

    let themes_changed = next.appearance != previous.appearance
        || next.dock.appearance != previous.dock.appearance
        || next.status_area.appearance != previous.status_area.appearance
        || next.desktop.appearance != previous.desktop.appearance
        || next.app_theme != previous.app_theme;
    if themes_changed {
        appearance::apply(app);
    }
    if next.language != previous.language || next.desktop.enabled != previous.desktop.enabled {
        tray::refresh_menu(app);
    }
    if !next.spotlight.enabled {
        notch::collapse(app, true);
    }
    if next.pause_in_fullscreen != previous.pause_in_fullscreen {
        fullscreen_pause::sync(app);
    }
    if next.quick_accent != previous.quick_accent {
        app.state::<QuickAccentService>().configure(app, &next.quick_accent);
    }
    if !audio::bars_enabled(app) {
        app.state::<AudioVisualizer>().set_wanted(false);
    }
    timer::sync_with_settings(app);
    if next.recents != previous.recents {
        recents::sync_with_settings(app, &previous.recents);
    }
    notch::sync_idle_visibility(app);
    if next.notch.brightness_bar != previous.notch.brightness_bar {
        crate::brightness_bar::sync(app);
    }
    if next.dock != previous.dock {
        dock::settings_changed(app, &previous.dock);
    }
    if next.status_area != previous.status_area {
        status_area::settings_changed(app, &previous.status_area);
    }
    if next.desktop != previous.desktop {
        desktop::settings_changed(app, &previous.desktop);
    }
    let (effects, effects_before) = (next.window_effects, previous.window_effects);
    if effects != effects_before
        || next.dock.enabled != previous.dock.enabled
        || next.dock.animation.speed != previous.dock.animation.speed
    {
        let asked = (effects.genie && !effects_before.genie) || (effects.wobble && !effects_before.wobble);
        window_effects::configure(app, &next, asked);
    }

    if next.admin_helper != previous.admin_helper {
        crate::admin_helper::setting_changed(app, next.admin_helper);
    }

    let index_changed = next.spotlight.index_files != previous.spotlight.index_files
        || next.spotlight.extra_folders != previous.spotlight.extra_folders;
    if index_changed {
        indexer::spawn_file_index(app);
    }

    let snapshot = snapshot(app);
    if let Err(error) = app.emit(SETTINGS_CHANGED_EVENT, &snapshot) {
        log::warn!("Cannot broadcast settings: {error}");
    }
    Ok(snapshot)
}

/// Takes or releases an action's shortcut after a change. Keeps the previous
/// one when the new one cannot be registered; the error stays visible through
/// `AppStatus`.
fn apply_shortcut(
    app: &AppHandle,
    action: HotkeyAction,
    (was_enabled, previous): (bool, &str),
    enabled: bool,
    wanted: &mut String,
) {
    if !enabled {
        hotkey::unregister(app, action);
        return;
    }
    let shortcut_changed = wanted.as_str() != previous;
    if was_enabled && !shortcut_changed {
        return;
    }
    if hotkey::register(app, action, wanted).is_err() && shortcut_changed {
        *wanted = previous.to_string();
    }
}
