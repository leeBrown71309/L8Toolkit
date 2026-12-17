//! Applies the appearance settings to native windows: the window theme drives
//! the title bar and `prefers-color-scheme`. Colors and materials are drawn
//! by the web layer (see `backdrop.rs` for why materials are not native).

use tauri::window::Color;
use tauri::{AppHandle, Manager, Theme};

use crate::desktop::is_desktop_label;
use crate::dock::is_dock_label;
use crate::notch::NOTCH_WINDOW_LABEL;
use crate::platform;
use crate::settings::{SettingsStore, ThemeMode};
use crate::settings_window::SETTINGS_WINDOW_LABEL;

/// `None` lets the window follow Windows' own light/dark setting.
pub fn window_theme(theme: ThemeMode) -> Option<Theme> {
    match theme {
        ThemeMode::System => None,
        ThemeMode::Dark => Some(Theme::Dark),
        ThemeMode::Light => Some(Theme::Light),
    }
}

/// Background of an opaque window before its page paints: the same ink as
/// `--ink-1` in tokens.css, so the first frames are never white.
pub fn window_background(theme: ThemeMode) -> Color {
    let light = match theme {
        ThemeMode::Light => true,
        ThemeMode::Dark => false,
        ThemeMode::System => platform::system_prefers_light(),
    };
    if light {
        Color(0xf6, 0xf6, 0xf4, 0xff)
    } else {
        Color(0x0b, 0x0b, 0x0d, 0xff)
    }
}

/// Five themes: the notch's, the status area's, the dock's, the desktop
/// widgets', and the app's own (Settings).
pub fn apply(app: &AppHandle) {
    let (notch_theme, status_theme, dock_theme, desktop_theme, app_theme) =
        app.state::<SettingsStore>().read(|settings| {
            (
                settings.appearance.theme,
                settings.status_area.appearance.theme,
                settings.dock.appearance.theme,
                settings.desktop.appearance.theme,
                settings.app_theme,
            )
        });
    let mut windows = vec![
        (NOTCH_WINDOW_LABEL.to_string(), notch_theme),
        (crate::status_area::WINDOW_LABEL.to_string(), status_theme),
        (SETTINGS_WINDOW_LABEL.to_string(), app_theme),
    ];
    // One dock per screen: they all wear the dock's theme.
    windows.extend(
        app.webview_windows().into_keys().filter(|label| is_dock_label(label)).map(|label| (label, dock_theme)),
    );
    windows.extend(
        app.webview_windows().into_keys().filter(|label| is_desktop_label(label)).map(|label| (label, desktop_theme)),
    );
    for (label, theme) in windows {
        if let Some(window) = app.get_webview_window(&label) {
            if let Err(error) = window.set_theme(window_theme(theme)) {
                log::warn!("Cannot set the {label} window theme: {error}");
            }
        }
    }
}
