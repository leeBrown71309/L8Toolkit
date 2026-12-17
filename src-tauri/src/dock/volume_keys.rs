//! The keyboard's volume keys show the dock's volume bar instead of Windows' own.
//!
//! The keys are held back from Windows (which would show its own bar), and
//! L8 changes the volume itself, by Windows' own step, then tells the dock the
//! user works on. A fullscreen app keeps Windows' behaviour, as for the
//! Windows key.
//!
//! The hook only decides; Core Audio and the dock are reached from a thread
//! of their own, as the hook must stay fast.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Mutex;
use std::thread;

use tauri::{AppHandle, Manager};

use crate::fullscreen_pause;
use crate::platform::{self, HookKey, KeyVerdict, KeyboardHook};
use crate::settings::DockSettings;

/// Windows' own step for one press of a volume key.
const KEY_STEP: f32 = 0.02;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum VolumeKey {
    Up,
    Down,
    Mute,
}

#[derive(Default)]
pub struct VolumeKeysService {
    hook: Mutex<Option<KeyboardHook>>,
}

fn is_wanted(dock: &DockSettings) -> bool {
    dock.enabled && dock.key_volume
}

/// Listens to the volume keys, or gives them back to Windows.
pub fn sync(app: &AppHandle, dock: &DockSettings) {
    let service = app.state::<VolumeKeysService>();
    let mut hook = service.hook.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if !is_wanted(dock) {
        if hook.take().is_some() {
            log::info!("The volume keys are back to Windows' volume bar");
        }
        return;
    }
    if hook.is_some() {
        return;
    }
    let (presses, receiver) = mpsc::channel();
    start_worker(app.clone(), receiver);
    match platform::install_keyboard_hook(hook_handler(app.clone(), presses)) {
        Ok(installed) => {
            log::info!("The volume keys show the dock's volume bar");
            *hook = Some(installed);
        }
        Err(error) => log::warn!("The volume keys stay with Windows: {error}"),
    }
}

/// The app stops: the keys are Windows' again.
pub fn release(app: &AppHandle) {
    if let Some(service) = app.try_state::<VolumeKeysService>() {
        service.hook.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take();
    }
}

fn volume_key(key: HookKey) -> Option<VolumeKey> {
    match key {
        HookKey::VolumeUp => Some(VolumeKey::Up),
        HookKey::VolumeDown => Some(VolumeKey::Down),
        HookKey::VolumeMute => Some(VolumeKey::Mute),
        _ => None,
    }
}

/// Runs inside the keyboard hook: decide fast, queue the rest.
fn hook_handler(app: AppHandle, presses: Sender<VolumeKey>) -> platform::KeyHandler {
    // A key taken when pressed is taken when released too, whatever happened between.
    let taken = AtomicBool::new(false);
    Box::new(move |stroke| {
        let Some(key) = volume_key(stroke.event.key) else {
            return KeyVerdict::Pass;
        };
        if !stroke.event.down {
            return if taken.swap(false, Ordering::SeqCst) { KeyVerdict::Swallow } else { KeyVerdict::Pass };
        }
        // Paused for a fullscreen app: Windows shows its own bar.
        if fullscreen_pause::is_active(&app) || presses.send(key).is_err() {
            return KeyVerdict::Pass;
        }
        taken.store(true, Ordering::SeqCst);
        KeyVerdict::Swallow
    })
}

fn start_worker(app: AppHandle, presses: Receiver<VolumeKey>) {
    let spawned = thread::Builder::new().name("volume-keys".into()).spawn(move || {
        for key in presses {
            let changed = match key {
                VolumeKey::Up => platform::change_master_volume(KEY_STEP),
                VolumeKey::Down => platform::change_master_volume(-KEY_STEP),
                VolumeKey::Mute => platform::toggle_master_mute(),
            };
            match changed {
                Ok(state) => super::show_key_volume(&app, state),
                Err(error) => log::warn!("Cannot change the volume: {error}"),
            }
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot start the volume keys: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_volume_keys_are_taken() {
        assert_eq!(volume_key(HookKey::VolumeUp), Some(VolumeKey::Up));
        assert_eq!(volume_key(HookKey::VolumeDown), Some(VolumeKey::Down));
        assert_eq!(volume_key(HookKey::VolumeMute), Some(VolumeKey::Mute));
        assert_eq!(volume_key(HookKey::Letter('a')), None);
        assert_eq!(volume_key(HookKey::Windows), None);
    }
}
