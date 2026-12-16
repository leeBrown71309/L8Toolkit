//! The Windows key alone opens L8's Start panel instead of Windows' Start menu.
//!
//! - `TapDetector`: tells a lone press from a shortcut (Win+E...), pure and
//!   unit tested.
//! - the rest: the keyboard hook around it, and the thread that opens the panel.
//!
//! No key is ever held back, so the Windows key cannot stay stuck and every
//! shortcut reaches Windows untouched. A lone press only gets a key that does
//! not exist slipped in just before its release: Windows then sees a shortcut
//! it does not know, and leaves its Start menu closed.
//!
//! Windows hides the keyboard from apps that are not elevated while an
//! administrator's window has the focus: its own Start menu opens there.

use std::sync::mpsc::{self, Receiver};
use std::sync::Mutex;
use std::thread;

use tauri::{AppHandle, Manager};

use crate::fullscreen_pause;
use crate::platform::{self, HookKey, KeyStroke, KeyVerdict, KeyboardHook, PressedModifiers};
use crate::settings::{DockSettings, StartMenuKind};

/// Follows the Windows keys, to tell when one is pressed and released alone.
#[derive(Debug, Default)]
struct TapDetector {
    /// The Windows key held since nothing else was pressed, by its key code.
    alone: Option<u32>,
}

impl TapDetector {
    /// `modifiers`: what was held just before this stroke. True when it ends a lone press.
    fn handle(&mut self, stroke: &KeyStroke, modifiers: PressedModifiers) -> bool {
        if stroke.event.key != HookKey::Windows {
            // Any other key makes it a shortcut. A release does not: it may be
            // the last letter typed before reaching for the Windows key.
            if stroke.event.down {
                self.alone = None;
            }
            return false;
        }
        if !stroke.event.down {
            return self.alone.take() == Some(stroke.code);
        }
        // Held down, a key repeats. Windows' own idea of "held" is what counts,
        // not ours: after Win+L the release happens on the lock screen, unseen.
        if !stroke.already_down {
            let PressedModifiers { shift, control, alt, windows } = modifiers;
            self.alone = (!(shift || control || alt || windows)).then_some(stroke.code);
        }
        false
    }

    fn reset(&mut self) {
        self.alone = None;
    }
}

#[derive(Default)]
pub struct WindowsKeyService {
    hook: Mutex<Option<KeyboardHook>>,
}

/// Windows' Start menu is replaced only where L8's own Start panel can open.
fn is_wanted(dock: &DockSettings) -> bool {
    dock.enabled && dock.start_menu == StartMenuKind::L8 && dock.start_windows_key
}

/// Listens to the Windows key, or lets it go back to Windows.
pub fn sync(app: &AppHandle, dock: &DockSettings) {
    let service = app.state::<WindowsKeyService>();
    let mut hook = service.hook.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if !is_wanted(dock) {
        if hook.take().is_some() {
            log::info!("The Windows key is back to Windows' Start menu");
        }
        return;
    }
    if hook.is_some() {
        return;
    }
    let (taps, receiver) = mpsc::channel();
    start_worker(app.clone(), receiver);
    match platform::install_keyboard_hook(hook_handler(app.clone(), taps)) {
        Ok(installed) => {
            log::info!("The Windows key opens the Start panel");
            *hook = Some(installed);
        }
        Err(error) => log::warn!("The Windows key stays with Windows' Start menu: {error}"),
    }
}

/// The app stops: the key is Windows' again.
pub fn release(app: &AppHandle) {
    if let Some(service) = app.try_state::<WindowsKeyService>() {
        service.hook.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take();
    }
}

/// Runs inside the keyboard hook: decide fast, queue the rest.
fn hook_handler(app: AppHandle, taps: mpsc::Sender<()>) -> platform::KeyHandler {
    let detector = Mutex::new(TapDetector::default());
    Box::new(move |stroke| {
        let mut detector = detector.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // Paused for a fullscreen app: the key does what Windows makes of it.
        if fullscreen_pause::is_active(&app) {
            detector.reset();
            return KeyVerdict::Pass;
        }
        // Keys typed by other programs count too: the on-screen keyboard,
        // remapped keys, a remote session.
        let tapped = detector.handle(&stroke, platform::pressed_modifiers());
        if tapped && taps.send(()).is_ok() {
            return KeyVerdict::PassMasked;
        }
        KeyVerdict::Pass
    })
}

fn start_worker(app: AppHandle, taps: Receiver<()>) {
    let spawned = thread::Builder::new().name("windows-key".into()).spawn(move || {
        // Ends when the hook (the only sender) is dropped.
        while taps.recv().is_ok() {
            super::toggle_start_from_key(&app);
        }
    });
    if let Err(error) = spawned {
        log::error!("Cannot follow the Windows key: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::HookEvent;

    const LEFT_WIN: u32 = 0x5B;
    const RIGHT_WIN: u32 = 0x5C;
    const NOTHING_HELD: PressedModifiers =
        PressedModifiers { shift: false, control: false, alt: false, windows: false };

    fn stroke(key: HookKey, code: u32, down: bool, already_down: bool) -> KeyStroke {
        KeyStroke { event: HookEvent { key, down }, code, already_down, simulated: false }
    }

    fn press(detector: &mut TapDetector, code: u32) -> bool {
        detector.handle(&stroke(HookKey::Windows, code, true, false), NOTHING_HELD)
    }

    fn release(detector: &mut TapDetector, code: u32) -> bool {
        detector.handle(&stroke(HookKey::Windows, code, false, true), NOTHING_HELD)
    }

    fn type_key(detector: &mut TapDetector, key: HookKey) {
        assert!(!detector.handle(&stroke(key, 0x45, true, false), NOTHING_HELD));
        assert!(!detector.handle(&stroke(key, 0x45, false, true), NOTHING_HELD));
    }

    #[test]
    fn either_windows_key_alone_is_a_tap_on_its_release() {
        for code in [LEFT_WIN, RIGHT_WIN] {
            let mut detector = TapDetector::default();
            assert!(!press(&mut detector, code));
            assert!(release(&mut detector, code));
            assert!(!release(&mut detector, code), "one press, one tap");
        }
    }

    #[test]
    fn a_shortcut_is_not_a_tap() {
        let mut detector = TapDetector::default();
        for key in [HookKey::Letter('e'), HookKey::Left, HookKey::Shift, HookKey::Other] {
            press(&mut detector, LEFT_WIN);
            type_key(&mut detector, key);
            assert!(!release(&mut detector, LEFT_WIN), "Win+{key:?}");
        }
        press(&mut detector, LEFT_WIN);
        assert!(release(&mut detector, LEFT_WIN), "the next press starts afresh");
    }

    #[test]
    fn held_down_it_repeats_and_is_still_one_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        for _ in 0..5 {
            assert!(!detector.handle(&stroke(HookKey::Windows, LEFT_WIN, true, true), NOTHING_HELD));
        }
        assert!(release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn repeating_after_a_shortcut_does_not_make_it_a_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        type_key(&mut detector, HookKey::Letter('e'));
        detector.handle(&stroke(HookKey::Windows, LEFT_WIN, true, true), NOTHING_HELD);
        assert!(!release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn a_modifier_held_first_makes_it_a_shortcut() {
        for modifiers in [
            PressedModifiers { control: true, ..NOTHING_HELD },
            PressedModifiers { shift: true, ..NOTHING_HELD },
            PressedModifiers { alt: true, ..NOTHING_HELD },
        ] {
            let mut detector = TapDetector::default();
            detector.handle(&stroke(HookKey::Windows, LEFT_WIN, true, false), modifiers);
            assert!(!release(&mut detector, LEFT_WIN), "{modifiers:?}");
        }
    }

    #[test]
    fn both_windows_keys_together_are_not_a_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        let other_held = PressedModifiers { windows: true, ..NOTHING_HELD };
        detector.handle(&stroke(HookKey::Windows, RIGHT_WIN, true, false), other_held);
        assert!(!release(&mut detector, RIGHT_WIN));
        assert!(!release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn the_last_letter_released_late_does_not_spoil_the_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        assert!(!detector.handle(&stroke(HookKey::Letter('o'), 0x4F, false, true), NOTHING_HELD));
        assert!(release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn a_release_missed_on_the_lock_screen_does_not_spoil_the_next_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        assert!(!detector.handle(&stroke(HookKey::Letter('l'), 0x4C, true, false), NOTHING_HELD));
        // Both releases go to the lock screen; back on the desktop:
        press(&mut detector, LEFT_WIN);
        assert!(release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn a_release_whose_press_was_not_seen_is_not_a_tap() {
        assert!(!release(&mut TapDetector::default(), LEFT_WIN));
    }

    #[test]
    fn paused_in_between_it_is_not_a_tap() {
        let mut detector = TapDetector::default();
        press(&mut detector, LEFT_WIN);
        detector.reset();
        assert!(!release(&mut detector, LEFT_WIN));
    }

    #[test]
    fn the_key_is_taken_only_while_l8s_own_start_panel_can_open() {
        let dock = DockSettings { enabled: true, ..DockSettings::default() };
        assert!(is_wanted(&dock));
        assert!(!is_wanted(&DockSettings { enabled: false, ..dock.clone() }));
        assert!(!is_wanted(&DockSettings { start_menu: StartMenuKind::Windows, ..dock.clone() }));
        assert!(!is_wanted(&DockSettings { start_windows_key: false, ..dock }));
    }
}
