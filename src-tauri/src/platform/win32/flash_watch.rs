//! Windows asking for attention: the ones whose taskbar button flashes
//! (a chat message, a finished download). Windows tells shell windows about
//! it through the "shell hook"; the dock reads the set to put a dot on the
//! app's icon until the user goes to that window.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, Once};
use std::thread;

use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW, RegisterShellHookWindow,
    RegisterWindowMessageW, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
};

/// The shell hook's codes (`HSHELL_*`): the high bit marks the "rude" variants.
const HSHELL_WINDOWDESTROYED: usize = 2;
const HSHELL_WINDOWACTIVATED: usize = 4;
const HSHELL_RUDEAPPACTIVATED: usize = 0x8004;
const HSHELL_FLASH: usize = 0x8006;

/// A handful of windows at most: a list is enough.
static FLASHING: Mutex<Vec<isize>> = Mutex::new(Vec::new());
/// The window message the shell hook posts (registered by name at run time).
static SHELL_HOOK_MESSAGE: AtomicU32 = AtomicU32::new(0);
static START: Once = Once::new();

fn flashing() -> std::sync::MutexGuard<'static, Vec<isize>> {
    FLASHING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// This window flashes and has not been visited since.
pub fn is_flashing(handle: isize) -> bool {
    flashing().contains(&handle)
}

/// Starts listening, from a thread of its own, for the rest of the app's life.
/// Calling it again does nothing.
pub fn start_flash_watch() {
    START.call_once(|| {
        let spawned = thread::Builder::new().name("flash-watch".into()).spawn(|| {
            // SAFETY: the window is created, pumped and used on this thread only.
            unsafe {
                let Ok(module) = GetModuleHandleW(None) else {
                    log::warn!("Dock: cannot find the app module for the attention watcher");
                    return;
                };
                let class = WNDCLASSW {
                    lpfnWndProc: Some(window_proc),
                    hInstance: module.into(),
                    lpszClassName: w!("L8FlashWatch"),
                    ..Default::default()
                };
                RegisterClassW(&class);
                // A hidden top-level window: the shell hook does not reach message-only ones.
                let window = CreateWindowExW(
                    WINDOW_EX_STYLE::default(),
                    w!("L8FlashWatch"),
                    w!(""),
                    WINDOW_STYLE::default(),
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    Some(module.into()),
                    None,
                );
                let window = match window {
                    Ok(window) => window,
                    Err(error) => {
                        log::warn!("Dock: cannot create the attention watcher: {error}");
                        return;
                    }
                };
                SHELL_HOOK_MESSAGE.store(RegisterWindowMessageW(w!("SHELLHOOK")), Ordering::SeqCst);
                if !RegisterShellHookWindow(window).as_bool() {
                    log::warn!("Dock: Windows refused the shell hook, no attention marks");
                    return;
                }
                let mut message = MSG::default();
                while GetMessageW(&mut message, None, 0, 0).as_bool() {
                    DispatchMessageW(&message);
                }
            }
        });
        if let Err(error) = spawned {
            log::warn!("Dock: cannot start the attention watcher: {error}");
        }
    });
}

/// What a shell hook event does to the set of flashing windows.
fn apply(code: usize, window: isize) {
    match code {
        HSHELL_FLASH => {
            let mut windows = flashing();
            if !windows.contains(&window) {
                windows.push(window);
            }
        }
        // The user went to the window, or it is gone: it flashes no more.
        HSHELL_WINDOWACTIVATED | HSHELL_RUDEAPPACTIVATED | HSHELL_WINDOWDESTROYED => {
            flashing().retain(|flashing| *flashing != window);
        }
        _ => {}
    }
}

unsafe extern "system" fn window_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let hook_message = SHELL_HOOK_MESSAGE.load(Ordering::SeqCst);
    if hook_message != 0 && message == hook_message {
        apply(wparam.0, lparam.0);
        return LRESULT(0);
    }
    // SAFETY: default handling for every other message.
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_flashes_until_it_is_visited_or_gone() {
        apply(HSHELL_FLASH, 4242);
        assert!(is_flashing(4242));
        apply(HSHELL_WINDOWACTIVATED, 4242);
        assert!(!is_flashing(4242));

        apply(HSHELL_FLASH, 4243);
        apply(HSHELL_WINDOWDESTROYED, 4243);
        assert!(!is_flashing(4243));

        apply(HSHELL_FLASH, 4244);
        apply(HSHELL_RUDEAPPACTIVATED, 4244);
        assert!(!is_flashing(4244));
    }
}
