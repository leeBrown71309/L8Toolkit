//! The Windows taskbar, stepped aside while L8's dock replaces it, and the
//! "app bar" registration that reserves the dock's strip of the screen.
//!
//! Windows has no API to replace its taskbar. Two knobs do it, both undone
//! when the dock goes away:
//! - the taskbar's auto-hide state (`SHAppBarMessage`), which gives its strip
//!   back to the windows;
//! - an empty window region on the taskbar: nothing of it is drawn and its
//!   2px auto-hide strip receives no pointer, so it never slides up, not even
//!   when the Start menu opens (hiding its window does not survive that:
//!   Explorer shows it again). Verified on Windows 11.

use std::mem::size_of;
use std::thread;
use std::time::{Duration, Instant};

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{CreateRectRgn, GetWindowRgnBox, SetWindowRgn, NULLREGION};
use windows::Win32::UI::Shell::{
    SHAppBarMessage, ABE_BOTTOM, ABM_GETSTATE, ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, ABM_SETSTATE,
    ABS_ALWAYSONTOP, ABS_AUTOHIDE, APPBARDATA,
};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, IsWindowVisible, SendMessageTimeoutW, ShowWindow, SMTO_ABORTIFHUNG, SW_SHOWNA, WM_APP, WM_NULL,
};

use crate::platform::ScreenRect;

/// Explorer's main taskbar (the one on the primary monitor).
const PRIMARY_TASKBAR_CLASS: PCWSTR = w!("Shell_TrayWnd");
/// Windows posts app bar notifications with this message; the dock reads its
/// position back instead of handling them, so the value only has to be unique.
const APP_BAR_CALLBACK_MESSAGE: u32 = WM_APP + 0x4c38;

fn app_bar_data(hwnd: HWND) -> APPBARDATA {
    APPBARDATA { cbSize: size_of::<APPBARDATA>() as u32, hWnd: hwnd, ..Default::default() }
}

/// Explorer's taskbar, skipping the hidden window of the same class the
/// status area creates to receive the notification-area icons (it sits above
/// Explorer's in the z-order on purpose).
fn primary_taskbar() -> Option<HWND> {
    let own_process = std::process::id();
    let mut after: Option<HWND> = None;
    loop {
        // SAFETY: plain window lookups by class name, from the top of the z-order.
        let found = unsafe { FindWindowExW(None, after, PRIMARY_TASKBAR_CLASS, PCWSTR::null()) }.ok()?;
        if super::process::window_process_id(found) != own_process {
            return Some(found);
        }
        after = Some(found);
    }
}

/// Handle of the primary taskbar, 0 while Explorer is not running (it
/// restarts with a new one).
pub fn primary_taskbar_handle() -> isize {
    primary_taskbar().map_or(0, |hwnd| hwnd.0 as isize)
}

const TASKBAR_POLL: Duration = Duration::from_millis(50);
const TASKBAR_ANSWER_TIMEOUT_MS: u32 = 500;

/// Shown, and its thread answers messages: the window alone appears earlier,
/// while Explorer still builds it.
fn primary_taskbar_answers() -> bool {
    let Some(taskbar) = primary_taskbar() else {
        return false;
    };
    // SAFETY: an empty message, with a time limit, to a window that may vanish.
    unsafe {
        IsWindowVisible(taskbar).as_bool()
            && SendMessageTimeoutW(
                taskbar,
                WM_NULL,
                WPARAM(0),
                LPARAM(0),
                SMTO_ABORTIFHUNG,
                TASKBAR_ANSWER_TIMEOUT_MS,
                None,
            )
            .0 != 0
    }
}

/// Waits until Explorer's taskbar is ready, at most `timeout`.
pub fn wait_for_taskbar(timeout: Duration) {
    let started = Instant::now();
    while !primary_taskbar_answers() && started.elapsed() < timeout {
        thread::sleep(TASKBAR_POLL);
    }
}

/// The user's own "Automatically hide the taskbar" choice.
pub fn taskbar_auto_hides() -> bool {
    let mut data = app_bar_data(HWND::default());
    // SAFETY: the structure is sized and owned here.
    let state = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut data) };
    state as u32 & ABS_AUTOHIDE != 0
}

pub fn set_taskbar_auto_hide(auto_hide: bool) {
    let Some(taskbar) = primary_taskbar() else {
        return;
    };
    let mut data = app_bar_data(taskbar);
    let state = if auto_hide { ABS_AUTOHIDE | ABS_ALWAYSONTOP } else { ABS_ALWAYSONTOP };
    data.lParam = LPARAM(state as isize);
    // SAFETY: the structure is sized and owned here.
    unsafe { SHAppBarMessage(ABM_SETSTATE, &mut data) };
}

/// True while the taskbar carries our empty region (Explorer drops it when
/// it restarts, and may replace it when its layout changes).
pub fn primary_taskbar_erased() -> bool {
    let Some(taskbar) = primary_taskbar() else {
        return false;
    };
    let mut bounds = RECT::default();
    // SAFETY: read-only query writing into a local RECT.
    let kind = unsafe { GetWindowRgnBox(taskbar, &mut bounds) };
    kind == NULLREGION
}

/// Erases the taskbar (empty window region) or gives it its full shape back.
pub fn erase_primary_taskbar(erased: bool) {
    let Some(taskbar) = primary_taskbar() else {
        return;
    };
    // SAFETY: on success the window owns the region (no DeleteObject); an
    // empty region hides the window without touching Explorer's state.
    unsafe {
        if erased {
            let region = CreateRectRgn(0, 0, 0, 0);
            SetWindowRgn(taskbar, Some(region), true);
        } else {
            SetWindowRgn(taskbar, None, true);
            // Earlier builds hid the window itself: make sure it is shown.
            let _ = ShowWindow(taskbar, SW_SHOWNA);
        }
    }
}

/// The taskbars Explorer shows on the other monitors ("Show my taskbar on
/// all displays"), one window each.
const SECONDARY_TASKBAR_CLASS: PCWSTR = w!("Shell_SecondaryTrayWnd");

fn secondary_taskbars() -> Vec<HWND> {
    let mut found = Vec::new();
    let mut after: Option<HWND> = None;
    // SAFETY: plain window lookups by class name, from the top of the z-order.
    while let Ok(taskbar) = unsafe { FindWindowExW(None, after, SECONDARY_TASKBAR_CLASS, PCWSTR::null()) } {
        found.push(taskbar);
        after = Some(taskbar);
    }
    found
}

fn has_empty_region(taskbar: HWND) -> bool {
    let mut bounds = RECT::default();
    // SAFETY: read-only query writing into a local RECT.
    unsafe { GetWindowRgnBox(taskbar, &mut bounds) == NULLREGION }
}

/// True while every taskbar of the other monitors carries our empty region
/// (also true when there is none).
pub fn secondary_taskbars_erased() -> bool {
    secondary_taskbars().into_iter().all(has_empty_region)
}

/// Erases the taskbars of the other monitors, or gives their shape back. Only
/// a taskbar that carries our empty region is touched when giving back: the
/// others are the user's, as Explorer made them.
pub fn erase_secondary_taskbars(erased: bool) {
    for taskbar in secondary_taskbars() {
        // SAFETY: on success the window owns the region (no DeleteObject).
        unsafe {
            if erased {
                if !has_empty_region(taskbar) {
                    SetWindowRgn(taskbar, Some(CreateRectRgn(0, 0, 0, 0)), true);
                }
            } else if has_empty_region(taskbar) {
                SetWindowRgn(taskbar, None, true);
            }
        }
    }
}

/// Reserves a strip of `height` pixels at the bottom of `monitor` for one of
/// our windows: maximised windows then stop above it. Returns the strip
/// Windows granted (it may move it above another app bar).
pub fn reserve_bottom_edge(window: isize, monitor: ScreenRect, height: i32) -> Result<ScreenRect, String> {
    let hwnd = HWND(window as *mut core::ffi::c_void);
    let mut data = app_bar_data(hwnd);
    data.uCallbackMessage = APP_BAR_CALLBACK_MESSAGE;
    // Registering twice is refused harmlessly: the window stays registered.
    // SAFETY: the structure is sized and owned here.
    unsafe { SHAppBarMessage(ABM_NEW, &mut data) };

    let (left, top, right, bottom) = monitor;
    data.uEdge = ABE_BOTTOM;
    data.rc = RECT { left, top: (bottom - height).max(top), right, bottom };
    // SAFETY: as above; QUERYPOS adjusts `rc` in place.
    unsafe { SHAppBarMessage(ABM_QUERYPOS, &mut data) };
    data.rc.top = (data.rc.bottom - height).max(top);
    // SAFETY: as above.
    if unsafe { SHAppBarMessage(ABM_SETPOS, &mut data) } == 0 {
        return Err("Windows refused to reserve the dock's strip".to_string());
    }
    Ok((data.rc.left, data.rc.top, data.rc.right, data.rc.bottom))
}

/// Gives the reserved strip back to the other windows.
pub fn release_edge(window: isize) {
    let mut data = app_bar_data(HWND(window as *mut core::ffi::c_void));
    // SAFETY: the structure is sized and owned here; unknown windows are ignored.
    unsafe { SHAppBarMessage(ABM_REMOVE, &mut data) };
}
