//! The windows a taskbar shows (the same ones Alt+Tab lists), for the dock.

use std::ffi::c_void;
use std::mem::size_of;

use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindow, GetWindowLongPtrW, GetWindowTextLengthW, GetWindowTextW, IsIconic, IsWindow,
    IsWindowVisible, PostMessageW, ShowWindow, GWL_EXSTYLE, GW_OWNER, SW_MINIMIZE, SW_RESTORE, WM_CLOSE,
    WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

use super::process::{process_image_path, window_process_id};
use super::window::force_foreground;
use crate::platform::AppWindow;

fn to_hwnd(handle: isize) -> HWND {
    HWND(handle as *mut c_void)
}

unsafe extern "system" fn collect_window(hwnd: HWND, found: LPARAM) -> BOOL {
    // SAFETY: `found` is the Vec passed by `list_app_windows`, alive during the enumeration.
    let found = unsafe { &mut *(found.0 as *mut Vec<HWND>) };
    found.push(hwnd);
    true.into()
}

/// Hidden by DWM: another virtual desktop, a suspended Store app, a shell
/// surface waiting to be shown.
fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: writes a u32 into a local of the right size.
    let read = unsafe {
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), size_of::<u32>() as u32)
    };
    read.is_ok() && cloaked != 0
}

/// Alt+Tab's rule: a visible, unowned, activatable window that is not a tool
/// window (unless it asks to be on the taskbar) and has a title.
fn belongs_on_taskbar(hwnd: HWND) -> bool {
    // SAFETY: read-only queries on a window handle from the enumeration.
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() || GetWindow(hwnd, GW_OWNER).is_ok() {
            return false;
        }
        let extended = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let app_window = extended & WS_EX_APPWINDOW.0 != 0;
        if !app_window && extended & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) != 0 {
            return false;
        }
        GetWindowTextLengthW(hwnd) > 0 && !is_cloaked(hwnd)
    }
}

fn window_title(hwnd: HWND) -> String {
    let mut buffer = [0u16; 512];
    // SAFETY: reads the title into a local buffer.
    let length = unsafe { GetWindowTextW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..length.max(0) as usize])
}

/// The windows a taskbar would show, topmost first, except those of
/// `own_process` (the dock and the notch themselves).
pub fn list_app_windows(own_process: u32) -> Vec<AppWindow> {
    let mut handles: Vec<HWND> = Vec::new();
    // SAFETY: the callback only pushes into `handles`, which outlives the call.
    if let Err(error) = unsafe { EnumWindows(Some(collect_window), LPARAM(&mut handles as *mut Vec<HWND> as isize)) } {
        log::debug!("Window enumeration stopped early: {error}");
    }
    handles
        .into_iter()
        .filter(|&hwnd| belongs_on_taskbar(hwnd))
        .filter_map(|hwnd| {
            let process_id = window_process_id(hwnd);
            if process_id == own_process {
                return None;
            }
            Some(AppWindow {
                handle: hwnd.0 as isize,
                title: window_title(hwnd),
                executable: process_image_path(process_id),
                // SAFETY: read-only query.
                minimized: unsafe { IsIconic(hwnd) }.as_bool(),
            })
        })
        .collect()
}

/// The process that owns a window (0 when it is gone).
pub fn window_process(handle: isize) -> u32 {
    window_process_id(to_hwnd(handle))
}

/// Brings a window to the front, restoring it when minimised.
pub fn activate_window(handle: isize) {
    let hwnd = to_hwnd(handle);
    // SAFETY: the handle is checked with IsWindow first.
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() {
            return;
        }
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
    }
    force_foreground(handle);
}

/// Asks a window to close, as its close button would (the app may ask to save).
pub fn close_window(handle: isize) {
    let hwnd = to_hwnd(handle);
    // SAFETY: posting a message to a window checked with IsWindow.
    unsafe {
        if IsWindow(Some(hwnd)).as_bool() {
            if let Err(error) = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) {
                log::warn!("Cannot close a window: {error}");
            }
        }
    }
}

pub fn minimize_window(handle: isize) {
    let hwnd = to_hwnd(handle);
    // SAFETY: the handle is checked with IsWindow first; the return value is the previous visibility.
    unsafe {
        if IsWindow(Some(hwnd)).as_bool() {
            let _ = ShowWindow(hwnd, SW_MINIMIZE);
        }
    }
}
