//! Every press of the left mouse button, wherever it lands, told to the
//! effects' thread.
//!
//! Windows' capture events only come when the app pressed takes the mouse,
//! and many apps that draw their own title bar never do (Arke, SDL and
//! Chromium windows): their Minimise button went by unseen, and Windows'
//! own animation played. A low-level hook sees every press.
//!
//! The hook has its own thread, which does nothing else: Windows drops a
//! hook that answers late, and the effects' thread is busy while it draws.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc;
use std::thread::{self, JoinHandle};

use windows::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, HC_ACTION, MSG,
    MSLLHOOKSTRUCT, WH_MOUSE_LL, WM_APP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_QUIT,
};

/// Posted to the effects' thread: the button went down at (wparam, lparam).
pub const PRESSED: u32 = WM_APP + 1;
/// Posted to the effects' thread: the button went up.
pub const RELEASED: u32 = WM_APP + 2;

/// The effects' thread, which the hook tells. Zero: nobody.
static LISTENER: AtomicU32 = AtomicU32::new(0);

/// The hook, until dropped.
pub struct Presses {
    thread_id: u32,
    thread: Option<JoinHandle<()>>,
}

impl Presses {
    /// Tells `listener` (a thread with a message queue) of every press.
    pub fn start(listener: u32) -> Result<Self, String> {
        LISTENER.store(listener, Ordering::Relaxed);
        let (ready, started) = mpsc::channel::<Result<u32, String>>();
        let thread = thread::Builder::new()
            .name("window-effects-presses".into())
            .spawn(move || {
                // SAFETY: the hook is installed, pumped and removed on this thread.
                unsafe {
                    let module = match GetModuleHandleW(None) {
                        Ok(module) => module,
                        Err(error) => {
                            let _ = ready.send(Err(format!("Cannot find the app module: {error}")));
                            return;
                        }
                    };
                    let hook = match SetWindowsHookExW(WH_MOUSE_LL, Some(on_mouse), Some(module.into()), 0) {
                        Ok(hook) => hook,
                        Err(error) => {
                            let _ = ready.send(Err(format!("Cannot follow the mouse: {error}")));
                            return;
                        }
                    };
                    let _ = ready.send(Ok(GetCurrentThreadId()));
                    // Low-level hooks are called through this thread's message loop.
                    let mut message = MSG::default();
                    while GetMessageW(&mut message, None, 0, 0).as_bool() {}
                    if let Err(error) = UnhookWindowsHookEx(hook) {
                        log::warn!("Cannot remove the mouse hook: {error}");
                    }
                }
            })
            .map_err(|error| format!("Cannot start the mouse hook: {error}"))?;
        match started.recv() {
            Ok(Ok(thread_id)) => Ok(Self { thread_id, thread: Some(thread) }),
            Ok(Err(error)) => {
                let _ = thread.join();
                Err(error)
            }
            Err(_) => Err("The mouse hook stopped unexpectedly".to_string()),
        }
    }
}

impl Drop for Presses {
    fn drop(&mut self) {
        LISTENER.store(0, Ordering::Relaxed);
        // SAFETY: posts to the hook thread's own queue.
        if let Err(error) = unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) } {
            log::warn!("Cannot stop the mouse hook: {error}");
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// Where a press told by `PRESSED` landed.
pub fn point_of(wparam: WPARAM, lparam: LPARAM) -> POINT {
    POINT { x: wparam.0 as i32, y: lparam.0 as i32 }
}

unsafe extern "system" fn on_mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let message = wparam.0 as u32;
    if code == HC_ACTION as i32 && (message == WM_LBUTTONDOWN || message == WM_LBUTTONUP) {
        let listener = LISTENER.load(Ordering::Relaxed);
        if listener != 0 {
            // SAFETY: for WH_MOUSE_LL with HC_ACTION, lparam points to an MSLLHOOKSTRUCT.
            let point = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) }.pt;
            let (kind, x, y) = match message {
                WM_LBUTTONDOWN => (PRESSED, point.x as isize as usize, point.y as isize),
                _ => (RELEASED, 0, 0),
            };
            // SAFETY: posts to the effects' thread queue; a stale id fails harmlessly.
            let _ = unsafe { PostThreadMessageW(listener, kind, WPARAM(x), LPARAM(y)) };
        }
    }
    // SAFETY: forwarding the untouched event down the hook chain.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
