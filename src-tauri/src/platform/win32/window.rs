use std::ffi::c_void;
use std::mem::size_of;

use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
    DWM_WINDOW_CORNER_PREFERENCE,
};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, OpenProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, GetClassNameW, GetCursorPos, GetDesktopWindow, GetForegroundWindow, GetShellWindow,
    GetWindowRect, GetWindowThreadProcessId, IsWindow, IsZoomed, SetForegroundWindow, SetWindowPos, ShowWindow,
    HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
};

use crate::platform::ScreenRect;

/// Windows of the shell that report a full-screen rect but are not
/// "fullscreen apps": the wallpaper hosts, and the surfaces of the Start
/// menu, search and notification center (transparent, monitor-sized).
const DESKTOP_WINDOW_CLASSES: [&str; 3] = ["WorkerW", "Progman", "Windows.UI.Core.CoreWindow"];

fn to_hwnd(handle: isize) -> HWND {
    HWND(handle as *mut c_void)
}

/// Shows a window without taking the focus from the app the user types in.
pub fn show_without_activation(handle: isize) {
    if handle == 0 {
        return;
    }
    // SAFETY: the handle is our own notch window; the return value is the previous visibility.
    let _ = unsafe { ShowWindow(to_hwnd(handle), SW_SHOWNOACTIVATE) };
}

pub fn foreground_window() -> isize {
    // SAFETY: read-only query.
    unsafe { GetForegroundWindow().0 as isize }
}

/// Gives focus back to the window that was active before the notch opened.
pub fn restore_foreground(handle: isize) {
    if handle == 0 {
        return;
    }
    let hwnd = to_hwnd(handle);
    // SAFETY: the handle is validated with IsWindow before use.
    unsafe {
        if IsWindow(Some(hwnd)).as_bool() {
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

/// Brings one of our windows to the foreground even when Windows' focus-steal
/// prevention would refuse it (e.g. when opened by hovering the notch).
/// Must run on the thread that owns the window.
pub fn force_foreground(handle: isize) {
    if handle == 0 {
        return;
    }
    let hwnd = to_hwnd(handle);
    // SAFETY: thread input is detached again before returning.
    unsafe {
        let foreground = GetForegroundWindow();
        if foreground == hwnd {
            return;
        }
        let foreground_thread = GetWindowThreadProcessId(foreground, None);
        let current_thread = GetCurrentThreadId();
        let attached = foreground_thread != 0
            && foreground_thread != current_thread
            && AttachThreadInput(foreground_thread, current_thread, true).as_bool();
        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        if attached {
            let _ = AttachThreadInput(foreground_thread, current_thread, false);
        }
    }
}

/// Minutes since local midnight (wall clock, daylight saving included).
pub fn local_minutes_of_day() -> u32 {
    // SAFETY: plain query of the local time.
    let now = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
    u32::from(now.wHour) * 60 + u32::from(now.wMinute)
}

/// The primary mouse button is held right now (a drag may be under way).
pub fn left_button_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON};
    // SAFETY: plain input state queries.
    unsafe {
        // Left-handed setups swap the buttons: the primary one is then the right.
        let primary = if GetSystemMetrics(SM_SWAPBUTTON) != 0 { VK_RBUTTON } else { VK_LBUTTON };
        GetAsyncKeyState(i32::from(primary.0)) < 0
    }
}

pub fn cursor_position() -> Option<(i32, i32)> {
    let mut point = POINT::default();
    // SAFETY: writes into a local POINT.
    unsafe { GetCursorPos(&mut point) }.ok().map(|_| (point.x, point.y))
}

/// Returns the monitor rect covered by the foreground window when that window
/// is fullscreen (games, videos, presentations), so the notch can step aside.
pub fn fullscreen_foreground_rect(own_window: isize) -> Option<ScreenRect> {
    // SAFETY: read-only window queries on the current foreground window.
    unsafe {
        let foreground = GetForegroundWindow();
        if foreground.is_invalid()
            || foreground.0 as isize == own_window
            || foreground == GetDesktopWindow()
            || foreground == GetShellWindow()
            || is_desktop_host(foreground)
        {
            return None;
        }
        // Our own windows are never "a fullscreen app": the Start panel's
        // stage covers the whole screen, and must not send the dock away.
        let mut process_id = 0u32;
        GetWindowThreadProcessId(foreground, Some(&mut process_id));
        if process_id == std::process::id() {
            return None;
        }

        // A maximized window can cover the whole monitor when the taskbar
        // auto-hides; that is not a fullscreen app.
        if IsZoomed(foreground).as_bool() {
            return None;
        }
        let mut window_rect = RECT::default();
        GetWindowRect(foreground, &mut window_rect).ok()?;

        let screen = screen_of(foreground)?;
        let covers_monitor = window_rect.left <= screen.0
            && window_rect.top <= screen.1
            && window_rect.right >= screen.2
            && window_rect.bottom >= screen.3;
        covers_monitor.then_some(screen)
    }
}

/// The whole area of the screen a window is on, for the most part.
unsafe fn screen_of(hwnd: HWND) -> Option<ScreenRect> {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: read-only queries; a stale handle gives the nearest screen.
    let known = unsafe { GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut info).as_bool() };
    let screen = info.rcMonitor;
    known.then_some((screen.left, screen.top, screen.right, screen.bottom))
}

/// The screen an app's window is on. None for the desktop and the shell's own
/// surfaces, which span the screens or belong to none.
pub fn window_screen(handle: isize) -> Option<ScreenRect> {
    let hwnd = to_hwnd(handle);
    // SAFETY: read-only queries; the handle is validated first.
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() || hwnd == GetDesktopWindow() || is_desktop_host(hwnd) {
            return None;
        }
        screen_of(hwnd)
    }
}

unsafe fn is_desktop_host(hwnd: HWND) -> bool {
    DESKTOP_WINDOW_CLASSES.contains(&class_name(hwnd).as_str())
}

fn class_name(hwnd: HWND) -> String {
    let mut buffer = [0u16; 64];
    // SAFETY: reads the class name into a local buffer.
    let length = unsafe { GetClassNameW(hwnd, &mut buffer) };
    if length <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buffer[..length as usize])
}

/// Window class of the focused window, for diagnostics (never its title,
/// which can name the user's documents).
pub fn foreground_window_class() -> String {
    // SAFETY: read-only query.
    class_name(unsafe { GetForegroundWindow() })
}

/// Puts a window on top of its band (topmost windows stay among the
/// topmost) without activating it: the dock over the Start panel's stage.
pub fn raise_window(handle: isize) {
    if handle == 0 {
        return;
    }
    // SAFETY: z-order change only; a stale handle just fails.
    let raised = unsafe {
        SetWindowPos(HWND(handle as _), Some(HWND_TOP), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE)
    };
    if let Err(error) = raised {
        log::debug!("Cannot raise window {handle:#x}: {error}");
    }
}

/// Blocks until the process `pid` ends, however it ends (quit, crash, or
/// killed from the Task Manager). True once it is gone, including when it
/// ended before it could be opened (a process of the same user can always be
/// opened for this while it runs).
pub fn wait_for_process_exit(pid: u32) -> bool {
    // SAFETY: a plain handle request; it is closed below.
    let Ok(process) = (unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }) else {
        return true;
    };
    // SAFETY: the handle is valid until closed right after.
    let outcome = unsafe { WaitForSingleObject(process, INFINITE) };
    // SAFETY: opened above, closed once.
    unsafe {
        let _ = CloseHandle(process);
    }
    outcome == WAIT_OBJECT_0
}

/// DWMWA_BORDER_COLOR value asking Windows 11 for no border at all.
const DWM_COLOR_NONE: u32 = 0xFFFF_FFFE;

/// Windows 11 frames every top-level window with a 1px border and rounded
/// corners, even undecorated transparent ones: around a window that only
/// draws a shape (the dock's previews), that frame reads as a pale card.
/// Asks for neither. Older Windows ignore both attributes.
pub fn remove_window_frame(handle: isize) {
    if handle == 0 {
        return;
    }
    let hwnd = HWND(handle as _);
    let border = DWM_COLOR_NONE;
    let corners = DWMWCP_DONOTROUND;
    // SAFETY: each value lives on the stack for the call, with its exact size.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            (&border as *const u32).cast(),
            size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&corners as *const DWM_WINDOW_CORNER_PREFERENCE).cast(),
            size_of_val(&corners) as u32,
        );
    }
}
