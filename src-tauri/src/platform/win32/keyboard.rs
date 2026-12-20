//! System-wide keyboard access for Quick Accent and the Windows key: a
//! low-level keyboard hook (sees every key before applications do, and may
//! hold one back) and typed text injection.
//!
//! One hook serves every handler, on its own thread with a message loop, as
//! Windows requires; it exists only while somebody listens.
//! Its callback must stay fast: Windows silently drops hooks that take more
//! than about a second, so the handler only updates state and queues work.

use std::cell::Cell;
use std::mem::size_of;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Mutex, RwLock};
use std::thread::{self, JoinHandle};

use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY, VK_BACK, VK_CAPITAL, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN,
    VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, HC_ACTION,
    KBDLLHOOKSTRUCT, LLKHF_INJECTED, MSG, WH_KEYBOARD_LL, WM_KEYDOWN, WM_QUIT, WM_SYSKEYDOWN,
};

use crate::platform::{HookEvent, HookKey, KeyStroke, KeyVerdict, PressedModifiers};

/// Sees every key typed, and says what becomes of it.
pub type KeyHandler = Box<dyn Fn(KeyStroke) -> KeyVerdict + Send + Sync>;

/// Who listens, by id; the callback (a plain function) reaches them here.
static HANDLERS: RwLock<Vec<(u64, KeyHandler)>> = RwLock::new(Vec::new());
/// The hook's thread while somebody listens. Never taken by the hook itself.
static HOOK_THREAD: Mutex<Option<HookThread>> = Mutex::new(None);
static NEXT_HANDLER_ID: AtomicU64 = AtomicU64::new(0);
/// The administrator helper runs: keys typed in an administrator's window
/// reach the handlers through it, never twice through this hook.
static DELEGATES_ELEVATED: AtomicBool = AtomicBool::new(false);

thread_local! {
    /// The modifiers the helper saw with the key it forwards (this process may not see them).
    static FORWARDED_MODIFIERS: Cell<Option<PressedModifiers>> = const { Cell::new(None) };
}

/// Marks the keys this app types itself, so the hook never reacts to them.
pub(super) const OWN_INPUT_MARK: usize = 0x4C38_4143; // "L8AC"

/// A key code no keyboard has and Windows gives no meaning to.
const VK_MASK: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);

/// Development builds can be driven by simulated keys (automated tests) when
/// L8_ACCEPT_SIMULATED_KEYS is set; real builds only listen to the keyboard.
fn accepts_simulated_keys() -> bool {
    cfg!(debug_assertions) && std::env::var_os("L8_ACCEPT_SIMULATED_KEYS").is_some()
}

struct HookThread {
    thread_id: u32,
    thread: JoinHandle<()>,
}

/// Stops listening when dropped; the last one out removes the hook.
pub struct KeyboardHook {
    id: u64,
}

impl Drop for KeyboardHook {
    fn drop(&mut self) {
        let mut hook_thread = HOOK_THREAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if remove_handler(self.id) {
            return;
        }
        let Some(HookThread { thread_id, thread }) = hook_thread.take() else {
            return;
        };
        // SAFETY: posting WM_QUIT to the hook thread's own message queue.
        if let Err(error) = unsafe { PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) } {
            log::warn!("Cannot stop the keyboard hook: {error}");
        }
        let _ = thread.join();
    }
}

/// True when others still listen.
fn remove_handler(id: u64) -> bool {
    let mut handlers = HANDLERS.write().unwrap_or_else(|poisoned| poisoned.into_inner());
    handlers.retain(|(other, _)| *other != id);
    !handlers.is_empty()
}

pub fn install_keyboard_hook(handler: KeyHandler) -> Result<KeyboardHook, String> {
    let mut hook_thread = HOOK_THREAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let id = NEXT_HANDLER_ID.fetch_add(1, Ordering::Relaxed);
    HANDLERS.write().unwrap_or_else(|poisoned| poisoned.into_inner()).push((id, handler));
    if hook_thread.is_none() {
        match start_hook_thread() {
            Ok(started) => *hook_thread = Some(started),
            Err(error) => {
                remove_handler(id);
                return Err(error);
            }
        }
    }
    Ok(KeyboardHook { id })
}

fn start_hook_thread() -> Result<HookThread, String> {
    let (ready, started) = mpsc::channel::<Result<u32, String>>();
    let thread = thread::Builder::new()
        .name("keyboard-hook".into())
        .spawn(move || {
            // SAFETY: the hook is installed, pumped and removed on this thread.
            unsafe {
                // Windows waits for this thread at every key, and lets the key
                // through without it when it answers late (a busy PC, a build):
                // the Windows key then opens Windows' Start menu. It only
                // ever wakes for a key, so running first costs nothing.
                if let Err(error) = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST) {
                    log::debug!("The keyboard hook keeps a normal priority: {error}");
                }
                let module = match GetModuleHandleW(None) {
                    Ok(module) => module,
                    Err(error) => {
                        let _ = ready.send(Err(format!("Cannot find the app module: {error}")));
                        return;
                    }
                };
                let hook = match SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), Some(module.into()), 0) {
                    Ok(hook) => hook,
                    Err(error) => {
                        let _ = ready.send(Err(format!("Cannot listen to the keyboard: {error}")));
                        return;
                    }
                };
                let _ = ready.send(Ok(GetCurrentThreadId()));
                // Low-level hooks are called through this thread's message loop.
                let mut message = MSG::default();
                while GetMessageW(&mut message, None, 0, 0).as_bool() {}
                if let Err(error) = UnhookWindowsHookEx(hook) {
                    log::warn!("Cannot remove the keyboard hook: {error}");
                }
            }
        })
        .map_err(|error| format!("Cannot start the keyboard hook: {error}"))?;

    match started.recv() {
        Ok(Ok(thread_id)) => Ok(HookThread { thread_id, thread }),
        Ok(Err(error)) => {
            let _ = thread.join();
            Err(error)
        }
        Err(_) => Err("The keyboard hook thread stopped unexpectedly".to_string()),
    }
}

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for WH_KEYBOARD_LL with HC_ACTION, lparam points to a KBDLLHOOKSTRUCT.
        let info = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        // Our own typed text comes back through the hook: let it pass untouched.
        // Keys for an administrator's window come through the helper instead.
        let delegated = DELEGATES_ELEVATED.load(Ordering::Relaxed) && super::elevation::foreground_is_elevated();
        if info.dwExtraInfo != OWN_INPUT_MARK && !delegated {
            let message = wparam.0 as u32;
            let stroke = KeyStroke {
                event: HookEvent {
                    key: hook_key(info.vkCode),
                    down: message == WM_KEYDOWN || message == WM_SYSKEYDOWN,
                },
                code: info.vkCode,
                already_down: is_held(VIRTUAL_KEY(info.vkCode as u16)),
                simulated: info.flags.0 & LLKHF_INJECTED.0 != 0 && !accepts_simulated_keys(),
            };
            match verdict(stroke) {
                KeyVerdict::Pass => {}
                // Sent here, out of the handlers' reach: typing calls this
                // very function again, for the keys typed.
                KeyVerdict::PassMasked => mask_windows_key(),
                KeyVerdict::Swallow => return LRESULT(1),
            }
        }
    }
    // SAFETY: forwarding the untouched event down the hook chain.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// While the administrator helper runs, it reports the keys typed in an
/// administrator's window (see `judge_forwarded`) and this hook leaves them.
pub fn delegate_elevated_keys(delegated: bool) {
    DELEGATES_ELEVATED.store(delegated, Ordering::Relaxed);
}

/// A key the helper saw in an administrator's window: what the handlers make
/// of it, as if this hook had seen it. The helper carries the verdict out.
pub fn judge_forwarded(stroke: KeyStroke, modifiers: PressedModifiers) -> KeyVerdict {
    FORWARDED_MODIFIERS.set(Some(modifiers));
    let judged = verdict(stroke);
    FORWARDED_MODIFIERS.set(None);
    judged
}

/// Every handler sees the key; the strongest verdict wins.
fn verdict(stroke: KeyStroke) -> KeyVerdict {
    let handlers = HANDLERS.read().unwrap_or_else(|poisoned| poisoned.into_inner());
    handlers.iter().map(|(_, handle)| handle(stroke)).max().unwrap_or(KeyVerdict::Pass)
}

/// Types the key that does not exist. From inside the hook it lands before
/// the key being reported, which Windows has not seen yet.
fn mask_windows_key() {
    let inputs = [key_input(VK_MASK, 0, KEYBD_EVENT_FLAGS(0)), key_input(VK_MASK, 0, KEYEVENTF_KEYUP)];
    // SAFETY: well-formed keyboard events, sized as Windows expects.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        log::warn!("Windows' Start menu could not be kept closed");
    }
}

/// Held right now. Inside the hook: before the key being reported.
fn is_held(key: VIRTUAL_KEY) -> bool {
    // SAFETY: plain key state query; a negative value means "held".
    unsafe { GetAsyncKeyState(i32::from(key.0)) < 0 }
}

/// Windows virtual-key codes of the keys Quick Accent reacts to.
fn hook_key(virtual_key: u32) -> HookKey {
    match virtual_key {
        0x41..=0x5A => HookKey::Letter(char::from(b'a' + (virtual_key - 0x41) as u8)),
        0x20 => HookKey::Space,
        0x25 => HookKey::Left,
        0x27 => HookKey::Right,
        0x1B => HookKey::Escape,
        0x10 | 0xA0 | 0xA1 => HookKey::Shift,
        0x11 | 0xA2 | 0xA3 => HookKey::Control,
        0x12 | 0xA4 | 0xA5 => HookKey::Alt,
        0x5B | 0x5C => HookKey::Windows,
        0xAF => HookKey::VolumeUp,
        0xAE => HookKey::VolumeDown,
        0xAD => HookKey::VolumeMute,
        _ => HookKey::Other,
    }
}

/// Modifiers held right now. Inside the hook this is the state before the
/// key being reported, which is exactly what decides if a letter is a shortcut.
pub fn pressed_modifiers() -> PressedModifiers {
    if let Some(forwarded) = FORWARDED_MODIFIERS.get() {
        return forwarded;
    }
    PressedModifiers {
        shift: is_held(VK_SHIFT),
        control: is_held(VK_CONTROL),
        alt: is_held(VK_MENU),
        windows: is_held(VK_LWIN) || is_held(VK_RWIN),
    }
}

pub fn caps_lock_on() -> bool {
    // SAFETY: plain key state query; the low bit is the toggle state.
    unsafe { GetKeyState(i32::from(VK_CAPITAL.0)) & 1 == 1 }
}

fn key_input(key: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: key, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: OWN_INPUT_MARK },
        },
    }
}

/// Erases `erase` characters with Backspace, then types `character`.
pub fn type_replacing(erase: u32, character: char) -> Result<(), String> {
    let mut inputs = Vec::new();
    for _ in 0..erase {
        inputs.push(key_input(VK_BACK, 0, KEYBD_EVENT_FLAGS(0)));
        inputs.push(key_input(VK_BACK, 0, KEYEVENTF_KEYUP));
    }
    let mut units = [0u16; 2];
    for &unit in character.encode_utf16(&mut units).iter() {
        inputs.push(key_input(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE));
        inputs.push(key_input(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
    }
    // SAFETY: well-formed keyboard events, sized as Windows expects.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows blocked the accented character".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::hook_key;
    use crate::platform::HookKey;

    #[test]
    fn virtual_keys_map_to_hook_keys() {
        assert_eq!(hook_key(0x41), HookKey::Letter('a'));
        assert_eq!(hook_key(0x5A), HookKey::Letter('z'));
        assert_eq!(hook_key(0x20), HookKey::Space);
        assert_eq!(hook_key(0xA1), HookKey::Shift);
        assert_eq!(hook_key(0x31), HookKey::Other);
    }
}
