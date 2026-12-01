//! The status area's "background apps": the icons other apps keep in the
//! notification area, received by the tray host (see platform), turned into
//! images for the page, and clicks passed back to their apps.
//!
//! The host runs only while the status area shows this item: it stands
//! between every app and Explorer's taskbar, which is not worth doing for
//! nothing.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::WINDOW_LABEL;
use crate::icons::encoding::png_data_url;
use crate::platform::{self, TrayClick, TrayIcon};
use crate::settings::{SettingsStore, StatusItem};

pub mod events {
    /// The icons changed (TrayIconView[]).
    pub const ICONS: &str = "status-area:tray";
}

/// An icon as the page draws it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayIconView {
    pub id: String,
    pub tooltip: String,
    /// PNG data URL.
    pub icon: String,
}

#[derive(Default)]
struct State {
    running: bool,
    icons: Vec<TrayIconView>,
    /// PNGs by icon id and pixel hash: most changes touch one icon only.
    encoded: HashMap<String, (u64, String)>,
}

#[derive(Default)]
pub struct TrayService {
    state: Mutex<State>,
}

impl TrayService {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn wanted(app: &AppHandle) -> bool {
    app.state::<SettingsStore>()
        .read(|settings| settings.status_area.enabled && settings.status_area.items.contains(&StatusItem::Tray))
}

pub fn start(app: &AppHandle) {
    app.manage(TrayService::default());
    sync(app);
}

/// Starts or stops the host to match the settings.
pub fn sync(app: &AppHandle) {
    let wanted = wanted(app);
    let service = app.state::<TrayService>();
    let running = service.state().running;
    if wanted == running {
        return;
    }
    if wanted {
        let handle = app.clone();
        match platform::start_tray_host(Box::new(move |icons| publish(&handle, icons))) {
            Ok(()) => {
                log::info!("Following the notification-area icons");
                service.state().running = true;
            }
            Err(error) => log::warn!("{error}"),
        }
    } else {
        platform::stop_tray_host();
        let mut state = service.state();
        state.running = false;
        state.icons.clear();
        state.encoded.clear();
    }
}

pub fn icons(app: &AppHandle) -> Vec<TrayIconView> {
    app.state::<TrayService>().state().icons.clone()
}

fn pixel_hash(icon: &TrayIcon) -> u64 {
    let mut hasher = DefaultHasher::new();
    icon.rgba.hash(&mut hasher);
    hasher.finish()
}

fn publish(app: &AppHandle, icons: Vec<TrayIcon>) {
    let service = app.state::<TrayService>();
    let views = {
        let mut state = service.state();
        let mut views = Vec::with_capacity(icons.len());
        for icon in &icons {
            let hash = pixel_hash(icon);
            let url = match state.encoded.get(&icon.id) {
                Some((known, url)) if *known == hash => url.clone(),
                _ => match png_data_url(&icon.rgba, icon.width, icon.height) {
                    Ok(url) => {
                        state.encoded.insert(icon.id.clone(), (hash, url.clone()));
                        url
                    }
                    Err(error) => {
                        log::warn!("Cannot encode a notification-area icon: {error}");
                        continue;
                    }
                },
            };
            let tooltip = if icon.tooltip.is_empty() {
                icon.executable.as_deref().map(app_name).unwrap_or_default()
            } else {
                icon.tooltip.clone()
            };
            views.push(TrayIconView { id: icon.id.clone(), tooltip, icon: url });
        }
        state.encoded.retain(|id, _| icons.iter().any(|icon| &icon.id == id));
        if state.icons == views {
            return;
        }
        state.icons = views.clone();
        views
    };
    if let Err(error) = app.emit_to(WINDOW_LABEL, events::ICONS, views) {
        log::warn!("Cannot update the background apps: {error}");
    }
}

/// "C:\\Apps\\discord.exe" → "discord": a name for icons without a tooltip.
fn app_name(path: &str) -> String {
    let file = path.rsplit(['\\', '/']).next().unwrap_or(path);
    file.strip_suffix(".exe").or_else(|| file.strip_suffix(".EXE")).unwrap_or(file).to_string()
}

/// A click on an icon, at a point of the status area's page (CSS px).
pub fn click(app: &AppHandle, id: &str, click: TrayClick, x: f64, y: f64) -> Result<(), String> {
    let (screen_x, screen_y) = super::to_screen(app, x, y).ok_or("The status area is not placed yet")?;
    platform::click_tray_icon(id, click, screen_x, screen_y)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icons_without_tooltip_get_their_app_name() {
        assert_eq!(app_name(r"C:\Apps\discord.exe"), "discord");
        assert_eq!(app_name("tool"), "tool");
    }
}
