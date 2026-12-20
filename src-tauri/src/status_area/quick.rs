//! The status area's optional quick settings (night light, airplane mode, do
//! not disturb, keyboard layout, VPN, hotspot). Only the items the user put on
//! the pill are read, about every two seconds, and the page is told only when
//! something changed; nothing runs while none of them is shown.
//!
//! Night light is L8's own warm tint: its state is a setting, applied here
//! whenever the settings change.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use super::WINDOW_LABEL;
use crate::platform::{self, ProjectionMode, QuickSettings, QuickWanted};
use crate::settings::{SettingsStore, StatusAreaSettings, StatusItem};

pub mod events {
    /// A quick setting changed (QuickSettings).
    pub const QUICK: &str = "status-area:quick";
}

const KEYBOARD_SETTLE: Duration = Duration::from_millis(150);

/// What the page was last told, to send only changes.
static LAST: Mutex<Option<QuickSettings>> = Mutex::new(None);

fn last() -> std::sync::MutexGuard<'static, Option<QuickSettings>> {
    LAST.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn status_settings(app: &AppHandle) -> StatusAreaSettings {
    app.state::<SettingsStore>().read(|settings| settings.status_area.clone())
}

fn shown(status: &StatusAreaSettings, item: StatusItem) -> bool {
    status.enabled && status.items.contains(&item)
}

/// The Windows switches the pill shows now.
fn wanted(status: &StatusAreaSettings) -> QuickWanted {
    QuickWanted {
        airplane_mode: shown(status, StatusItem::Airplane),
        do_not_disturb: shown(status, StatusItem::DoNotDisturb),
        keyboard: shown(status, StatusItem::Keyboard),
        vpn: shown(status, StatusItem::Vpn),
        hotspot: shown(status, StatusItem::Hotspot),
    }
}

fn read(status: &StatusAreaSettings) -> QuickSettings {
    let mut current = platform::quick_settings(wanted(status));
    current.night_light = shown(status, StatusItem::NightLight).then_some(status.night_light);
    current.night_light_warmth = status.night_light_warmth;
    current
}

/// What the page needs when it opens.
pub fn view(app: &AppHandle) -> QuickSettings {
    let current = read(&status_settings(app));
    *last() = Some(current.clone());
    current
}

/// Reads the shown quick settings and tells the page if any changed (always
/// when `force`, after the user changed which ones are shown).
pub fn refresh(app: &AppHandle, force: bool) {
    let status = status_settings(app);
    if !wanted(&status).any() && !shown(&status, StatusItem::NightLight) {
        *last() = None;
        return;
    }
    let current = read(&status);
    let changed = {
        let mut previous = last();
        let changed = force || previous.as_ref() != Some(&current);
        *previous = Some(current.clone());
        changed
    };
    if changed {
        if let Err(error) = app.emit_to(WINDOW_LABEL, events::QUICK, current) {
            log::warn!("Cannot update the quick settings: {error}");
        }
    }
}

/// Puts the warm tint on the screen, or takes it off, as the settings say.
pub fn apply_night_light(app: &AppHandle) {
    let tint = status_settings(app).night_light_tint();
    match platform::set_screen_tint(tint) {
        Ok(()) => log::debug!("Night light tint: {tint:?}"),
        Err(error) => log::warn!("Cannot apply the night light tint: {error}"),
    }
}

/// Applies a switch, logs how it went, then tells the page how Windows ended up.
fn switch(app: &AppHandle, what: &str, apply: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    let outcome = apply();
    match &outcome {
        Ok(()) => log::info!("Quick setting switched: {what}"),
        Err(error) => log::warn!("Cannot switch {what}: {error}"),
    }
    refresh(app, true);
    outcome
}

/// Saves a change of the night light settings (applied by `settings_changed`).
fn update_night_light(app: &AppHandle, change: impl FnOnce(&mut StatusAreaSettings)) -> Result<(), String> {
    let mut next = app.state::<SettingsStore>().get();
    change(&mut next.status_area);
    crate::settings_sync::apply(app, next).map(|_| ()).map_err(|error| error.to_string())
}

pub fn set_night_light(app: &AppHandle, on: bool) -> Result<(), String> {
    switch(app, if on { "night light on" } else { "night light off" }, || {
        update_night_light(app, |status| status.night_light = on)
    })
}

pub fn set_night_light_warmth(app: &AppHandle, warmth: u8) -> Result<(), String> {
    update_night_light(app, |status| status.night_light_warmth = warmth)
}

pub fn set_airplane_mode(app: &AppHandle, on: bool) -> Result<(), String> {
    switch(app, if on { "airplane mode on" } else { "airplane mode off" }, || platform::set_airplane_mode(on))
}

pub fn set_do_not_disturb(app: &AppHandle, on: bool) -> Result<(), String> {
    switch(app, if on { "do not disturb on" } else { "do not disturb off" }, || platform::set_do_not_disturb(on))
}

pub fn set_hotspot(app: &AppHandle, on: bool) -> Result<(), String> {
    switch(app, if on { "mobile hotspot on" } else { "mobile hotspot off" }, || platform::set_hotspot(on))
}

pub fn next_keyboard_layout(app: &AppHandle) -> Result<(), String> {
    switch(app, "to the next keyboard layout", || {
        platform::next_keyboard_layout()?;
        // The window changes layout when it handles the message: read after it.
        std::thread::sleep(KEYBOARD_SETTLE);
        Ok(())
    })
}

pub fn project_screen(mode: ProjectionMode) -> Result<(), String> {
    let outcome = platform::project_screen(mode);
    match &outcome {
        Ok(()) => log::info!("Screen mode chosen: {mode:?}"),
        Err(error) => log::warn!("Cannot change the screen mode: {error}"),
    }
    outcome
}
