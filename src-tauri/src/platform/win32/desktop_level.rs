//! Windows living at the desktop's level: right above the wallpaper, under
//! every app. Also Explorer's own desktop icons.
//!
//! The widgets stay ordinary top-level windows. Making them children of
//! Explorer's desktop would be simpler, but they would disappear with it each
//! time it restarts, and recent Windows builds changed that window tree.

use std::ffi::c_void;

use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, FindWindowW, GetWindow, GetWindowLongPtrW, IsIconic, IsWindow, IsWindowVisible, SendMessageTimeoutW,
    SetWindowPos, GWL_EXSTYLE, GW_HWNDNEXT, GW_HWNDPREV, HWND_NOTOPMOST, HWND_TOP, HWND_TOPMOST, SMTO_ABORTIFHUNG,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSENDCHANGING, SWP_NOSIZE, WM_COMMAND, WS_EX_NOACTIVATE, WS_EX_TOPMOST,
};

/// What "View > Show desktop icons" sends to Explorer's desktop view.
const TOGGLE_DESKTOP_ICONS: usize = 0x7402;
const EXPLORER_TIMEOUT_MS: u32 = 1000;
/// Windows tried in turn above the desktop, when Windows refuses the first ones.
const PLACES_TRIED: usize = 8;

fn to_hwnd(handle: isize) -> HWND {
    HWND(handle as *mut c_void)
}

fn is_topmost(hwnd: HWND) -> bool {
    // SAFETY: read-only query; a stale handle reads 0.
    unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 }
}

fn try_place_after(hwnd: HWND, after: HWND) -> windows::core::Result<()> {
    let flags = SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOSENDCHANGING;
    // SAFETY: z-order change only; a stale handle just fails.
    unsafe { SetWindowPos(hwnd, Some(after), 0, 0, 0, 0, flags) }
}

fn place_after(hwnd: HWND, after: HWND) {
    if let Err(error) = try_place_after(hwnd, after) {
        log::debug!("Cannot place a window on the desktop: {error}");
    }
}

/// Right after `above`, the window just over the desktop. Windows refuses to
/// place it after a window of an app run as administrator (often an invisible
/// one): then after the next one up. Invisible windows left under it change
/// nothing to what is seen, and the place is then taken for good, not tried
/// again at every check.
fn place_over_desktop(hwnd: HWND, above: HWND) {
    let mut after = above;
    for _ in 0..PLACES_TRIED {
        let Err(error) = try_place_after(hwnd, after) else {
            return;
        };
        // SAFETY: read-only query.
        match unsafe { GetWindow(after, GW_HWNDPREV) } {
            Ok(next) if next != hwnd && !is_topmost(next) => after = next,
            _ => return log::debug!("Cannot place a window on the desktop: {error}"),
        }
    }
    log::debug!("Cannot place a window on the desktop: refused {PLACES_TRIED} times");
}

/// Keeps a window right above the desktop, so under every app. Does nothing
/// when it is already there: cheap enough to call several times per second.
///
/// "Show desktop" (Win+D) raises the desktop itself above the apps, even among
/// the topmost windows: the window follows it there, and back down with it.
/// Returns true when the window had to move.
pub fn settle_on_desktop(handle: isize) -> bool {
    let hwnd = to_hwnd(handle);
    // SAFETY: read-only queries walking the z-order.
    unsafe {
        if handle == 0 || !IsWindow(Some(hwnd)).as_bool() {
            return false;
        }
        let Ok(desktop) = FindWindowW(w!("Progman"), None) else {
            // Explorer is restarting: placed again once its desktop is back.
            return false;
        };
        if sits_right_above(hwnd, desktop) {
            return false;
        }
        if is_topmost(desktop) {
            place_after(hwnd, HWND_TOPMOST);
            return true;
        }
        if is_topmost(hwnd) {
            place_after(hwnd, HWND_NOTOPMOST);
        }
        match GetWindow(desktop, GW_HWNDPREV) {
            // Right after a topmost window means the top of the ordinary ones.
            Ok(above) if above != hwnd && !is_topmost(above) => place_over_desktop(hwnd, above),
            Ok(above) if above == hwnd => {}
            _ => place_after(hwnd, HWND_TOP),
        }
        true
    }
}

/// Nothing the user sees stands between the window and the desktop under it.
unsafe fn sits_right_above(hwnd: HWND, desktop: HWND) -> bool {
    let mut below = hwnd;
    loop {
        // SAFETY: read-only queries; a window that closes meanwhile ends the walk.
        let Ok(next) = (unsafe { GetWindow(below, GW_HWNDNEXT) }) else {
            return false;
        };
        if next == desktop {
            return true;
        }
        // SAFETY: same.
        let seen = unsafe { IsWindowVisible(next).as_bool() && !IsIconic(next).as_bool() };
        if seen && !is_own_layer(next) {
            return false;
        }
        below = next;
    }
}

/// The widgets of the other screens share the desktop's level (the app's
/// Settings window, which takes the focus, does not).
fn is_own_layer(hwnd: HWND) -> bool {
    // SAFETY: read-only query; a stale handle reads 0.
    let extended = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 };
    extended & WS_EX_NOACTIVATE.0 != 0 && super::process::window_process_id(hwnd) == std::process::id()
}

/// Explorer's view of the desktop icons: under Progman, or under a WorkerW
/// when something (a wallpaper app) moved it there.
fn icons_view() -> Option<HWND> {
    // SAFETY: read-only window searches.
    unsafe {
        let view_in = |parent: HWND| FindWindowExW(Some(parent), None, w!("SHELLDLL_DefView"), None).ok();
        if let Some(view) = FindWindowW(w!("Progman"), None).ok().and_then(view_in) {
            return Some(view);
        }
        let mut worker = None;
        while let Ok(next) = FindWindowExW(None, worker, w!("WorkerW"), None) {
            if let Some(view) = view_in(next) {
                return Some(view);
            }
            worker = Some(next);
        }
        None
    }
}

/// Whether Explorer shows the desktop icons. None while it is not ready.
pub fn desktop_icons_visible() -> Option<bool> {
    let view = icons_view()?;
    // SAFETY: read-only queries.
    unsafe {
        let list = FindWindowExW(Some(view), None, w!("SysListView32"), None).ok()?;
        Some(IsWindowVisible(list).as_bool())
    }
}

/// Shows or hides Explorer's desktop icons, as its own "Show desktop icons".
pub fn set_desktop_icons_visible(visible: bool) -> Result<(), String> {
    match desktop_icons_visible() {
        None => return Err("Explorer's desktop is not ready".to_string()),
        Some(current) if current == visible => return Ok(()),
        Some(_) => {}
    }
    let view = icons_view().ok_or_else(|| "Explorer's desktop is not ready".to_string())?;
    // SAFETY: a plain command; the timeout keeps a hung Explorer from blocking the app.
    let sent = unsafe {
        SendMessageTimeoutW(
            view,
            WM_COMMAND,
            WPARAM(TOGGLE_DESKTOP_ICONS),
            LPARAM(0),
            SMTO_ABORTIFHUNG,
            EXPLORER_TIMEOUT_MS,
            None,
        )
    };
    if sent.0 == 0 && desktop_icons_visible() != Some(visible) {
        return Err("Explorer did not answer".to_string());
    }
    Ok(())
}
