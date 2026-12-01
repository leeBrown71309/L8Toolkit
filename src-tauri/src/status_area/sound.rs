//! The status area's sound: kept current by Windows' notifications (devices,
//! volume), plus the per-app mixer, read twice a second only while the sound
//! panel shows it.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::WINDOW_LABEL;
use crate::platform::{self, AppAudio, AudioFlow, SoundChange, SoundSnapshot};

pub mod events {
    /// The devices or the default devices' levels changed (SoundSnapshot).
    pub const SOUND: &str = "status-area:sound";
    /// The mixer's apps changed (AppAudio[]), sent only while it is watched.
    pub const APPS: &str = "status-area:apps";
}

#[derive(Default)]
struct State {
    snapshot: SoundSnapshot,
    apps: Vec<AppAudio>,
    /// The sound panel is open: the mixer is read on every watcher pass.
    mixer_watched: bool,
}

#[derive(Default)]
pub struct SoundService {
    state: Mutex<State>,
}

impl SoundService {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// What the page reads when it loads.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundView {
    #[serde(flatten)]
    pub snapshot: SoundSnapshot,
    pub apps: Vec<AppAudio>,
}

/// Reads the devices once and starts following them.
pub fn start(app: &AppHandle) {
    let service = SoundService::default();
    service.state().snapshot = platform::sound_snapshot();
    app.manage(service);
    let handle = app.clone();
    if let Err(error) = platform::watch_sound(Box::new(move |change| refresh(&handle, change))) {
        log::warn!("Cannot follow the sound devices: {error}");
    }
}

pub fn view(app: &AppHandle) -> SoundView {
    let service = app.state::<SoundService>();
    let state = service.state();
    SoundView { snapshot: state.snapshot.clone(), apps: state.apps.clone() }
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

/// Re-reads what changed and tells the page when it really differs.
fn refresh(app: &AppHandle, change: SoundChange) {
    let service = app.state::<SoundService>();
    let next = match change {
        SoundChange::Devices => platform::sound_snapshot(),
        SoundChange::Levels => {
            let (output, input) = platform::sound_levels();
            SoundSnapshot { output, input, ..service.state().snapshot.clone() }
        }
    };
    let changed = {
        let mut state = service.state();
        let changed = state.snapshot != next;
        state.snapshot = next.clone();
        changed
    };
    if changed {
        log_failure("update the sound state", app.emit_to(WINDOW_LABEL, events::SOUND, next));
    }
    // Another output means another mixer.
    if change == SoundChange::Devices {
        refresh_apps(app);
    }
}

/// Reads the mixer when the panel shows it; called by the watcher.
pub fn refresh_apps(app: &AppHandle) {
    let service = app.state::<SoundService>();
    if !service.state().mixer_watched {
        return;
    }
    let apps = platform::audio_apps();
    let changed = {
        let mut state = service.state();
        let changed = state.apps != apps;
        state.apps = apps.clone();
        changed
    };
    if changed {
        log_failure("update the mixer", app.emit_to(WINDOW_LABEL, events::APPS, apps));
    }
}

/// The sound panel opened (true) or closed: the mixer is read only meanwhile.
pub fn watch_mixer(app: &AppHandle, watched: bool) -> Vec<AppAudio> {
    let service = app.state::<SoundService>();
    service.state().mixer_watched = watched;
    if !watched {
        return Vec::new();
    }
    let apps = platform::audio_apps();
    service.state().apps = apps.clone();
    apps
}

pub fn set_volume(flow: AudioFlow, volume: f32) -> Result<(), String> {
    platform::set_endpoint_volume(flow, volume)
}

pub fn set_mute(flow: AudioFlow, muted: bool) -> Result<(), String> {
    platform::set_endpoint_mute(flow, muted)
}

pub fn set_default_device(id: &str) -> Result<(), String> {
    platform::set_default_audio_device(id)
}

/// An app's level or mute changed from the mixer: the page hears it back at once.
pub fn set_app_volume(app: &AppHandle, id: &str, volume: f32) -> Result<(), String> {
    platform::set_app_volume(id, volume)?;
    refresh_apps(app);
    Ok(())
}

pub fn set_app_mute(app: &AppHandle, id: &str, muted: bool) -> Result<(), String> {
    platform::set_app_mute(id, muted)?;
    refresh_apps(app);
    Ok(())
}
