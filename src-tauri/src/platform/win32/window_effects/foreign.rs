//! What the effects do to the windows of other apps: hide one while its
//! picture moves in its place, and keep Windows' own animation quiet. Both
//! are written on the window itself (a property), so that whoever comes next
//! (the guard process, the next start) can undo them after a crash.

use std::mem::size_of;

use windows::core::{w, BOOL, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HANDLE, HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmSetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    DWMWA_TRANSITIONS_FORCEDISABLED,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetAncestor, GetLayeredWindowAttributes, GetPropW, GetWindowLongPtrW, IsHungAppWindow, IsIconic,
    IsWindowVisible, RemovePropW, SendMessageTimeoutW, SetLayeredWindowAttributes, SetPropW, SetWindowLongPtrW,
    GA_ROOT, GWL_EXSTYLE, GWL_STYLE, HTCAPTION, HTCLIENT, HTMINBUTTON, LAYERED_WINDOW_ATTRIBUTES_FLAGS, LWA_ALPHA,
    LWA_COLORKEY, SMTO_ABORTIFHUNG, WM_NCHITTEST, WS_CAPTION, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_THICKFRAME,
};

use crate::window_effects::minimize_button::HitArea;
use crate::window_effects::Frame;

const HIDDEN_PROPERTY: PCWSTR = w!("L8ToolkitHidden");
const QUIET_PROPERTY: PCWSTR = w!("L8ToolkitQuiet");

/// What `HIDDEN_PROPERTY` holds: how the window was before.
const WAS_HIDDEN: usize = 1;
const WAS_LAYERED: usize = 2;
const ALPHA_SHIFT: usize = 8;

/// What `QUIET_PROPERTY` holds: anything but zero.
const MARKED: usize = 1;

/// Not zero: Windows sends the clicks on a fully transparent window to the
/// one below. Nobody can see one part in 255.
const ALMOST_INVISIBLE: u8 = 1;

fn ex_style(hwnd: HWND) -> isize {
    // SAFETY: read-only query; a stale handle gives 0.
    unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) }
}

/// A window the user can move and minimise, in a state to be animated.
pub fn is_animatable(hwnd: HWND) -> bool {
    // SAFETY: read-only queries.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
        let is_app = style & (WS_CAPTION.0 | WS_THICKFRAME.0) != 0 && ex_style(hwnd) as u32 & WS_EX_TOOLWINDOW.0 == 0;
        is_app && IsWindowVisible(hwnd).as_bool() && !IsHungAppWindow(hwnd).as_bool() && !is_cloaked(hwnd)
    }
}

/// On another virtual desktop, or suspended.
fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: writes a u32 into a local of the right size.
    let read = unsafe {
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), size_of::<u32>() as u32)
    };
    read.is_ok() && cloaked != 0
}

pub fn is_minimized(hwnd: HWND) -> bool {
    // SAFETY: read-only query.
    unsafe { IsIconic(hwnd) }.as_bool()
}

pub fn root_of(hwnd: HWND) -> HWND {
    // SAFETY: read-only query.
    unsafe { GetAncestor(hwnd, GA_ROOT) }
}

/// The window as the user sees it, without its invisible borders.
pub fn visible_frame(hwnd: HWND) -> Option<Frame> {
    let mut rect = RECT::default();
    // SAFETY: writes a RECT into a local of the right size.
    unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&mut rect as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        )
    }
    .ok()?;
    frame_of(rect)
}

fn frame_of(rect: RECT) -> Option<Frame> {
    let (width, height) = ((rect.right - rect.left) as f32, (rect.bottom - rect.top) as f32);
    (width > 1.0 && height > 1.0).then_some(Frame { left: rect.left as f32, top: rect.top as f32, width, height })
}

pub fn scale_of(hwnd: HWND) -> f32 {
    // SAFETY: read-only query; 0 for a stale handle.
    let dpi = unsafe { GetDpiForWindow(hwnd) };
    if dpi == 0 {
        1.0
    } else {
        dpi as f32 / 96.0
    }
}

const ANSWER_TIMEOUT_MS: u32 = 40;

/// What the window says is at this point of the screen (HT... value).
fn hit_test(hwnd: HWND, point: POINT) -> Option<u32> {
    let position = (((point.y & 0xFFFF) << 16) | (point.x & 0xFFFF)) as isize;
    let mut answer = 0usize;
    // SAFETY: a question without side effects, with a time limit.
    let sent = unsafe {
        SendMessageTimeoutW(
            hwnd,
            WM_NCHITTEST,
            WPARAM(0),
            LPARAM(position),
            SMTO_ABORTIFHUNG,
            ANSWER_TIMEOUT_MS,
            Some(&mut answer),
        )
    };
    (sent.0 != 0).then_some(answer as u32)
}

pub fn area_at(hwnd: HWND, point: POINT) -> HitArea {
    match hit_test(hwnd, point) {
        Some(HTMINBUTTON) => HitArea::MinimizeButton,
        Some(HTCAPTION | HTCLIENT) => HitArea::Unknown,
        _ => HitArea::Other,
    }
}

/// The pointer is on an edge or a corner: the window is being resized, not moved.
pub fn is_on_edge(hwnd: HWND, point: POINT) -> bool {
    // HTGROWBOX (4), and HTLEFT (10) to HTBOTTOMRIGHT (17).
    matches!(hit_test(hwnd, point), Some(4 | 10..=17))
}

/// A window made invisible in place; visible again when dropped.
pub struct Hidden(HWND);

impl Hidden {
    /// None when Windows refuses (an app run as administrator), or when the
    /// window draws its own transparency, which could not be given back.
    pub fn hide(hwnd: HWND) -> Option<Self> {
        let layered = ex_style(hwnd) & WS_EX_LAYERED.0 as isize != 0;
        let mut alpha = 255u8;
        if layered {
            let mut flags = LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
            // SAFETY: reads into locals; fails for a window that draws its own transparency.
            unsafe { GetLayeredWindowAttributes(hwnd, None, Some(&mut alpha), Some(&mut flags)) }.ok()?;
            if flags.contains(LWA_COLORKEY) {
                return None;
            }
            if !flags.contains(LWA_ALPHA) {
                alpha = 255;
            }
        }
        let before = WAS_HIDDEN | if layered { WAS_LAYERED } else { 0 } | (usize::from(alpha) << ALPHA_SHIFT);
        // SAFETY: changes the look of a live window, noted on it first.
        unsafe {
            SetPropW(hwnd, HIDDEN_PROPERTY, Some(HANDLE(before as *mut _))).ok()?;
            if !layered {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style(hwnd) | WS_EX_LAYERED.0 as isize);
            }
            if SetLayeredWindowAttributes(hwnd, COLORREF(0), ALMOST_INVISIBLE, LWA_ALPHA).is_err() {
                reveal(hwnd);
                return None;
            }
        }
        Some(Self(hwnd))
    }
}

impl Drop for Hidden {
    fn drop(&mut self) {
        reveal(self.0);
    }
}

/// Gives a hidden window its look back. Nothing to do for any other.
fn reveal(hwnd: HWND) {
    // SAFETY: the property only holds a number; a stale handle fails harmlessly.
    unsafe {
        let before = GetPropW(hwnd, HIDDEN_PROPERTY).0 as usize;
        if before & WAS_HIDDEN == 0 {
            return;
        }
        let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), (before >> ALPHA_SHIFT) as u8, LWA_ALPHA);
        if before & WAS_LAYERED == 0 {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style(hwnd) & !(WS_EX_LAYERED.0 as isize));
        }
        let _ = RemovePropW(hwnd, HIDDEN_PROPERTY);
    }
}

fn set_transitions_off(hwnd: HWND, off: bool) -> bool {
    let value = BOOL::from(off);
    // SAFETY: the value lives through the call, with its exact size.
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_TRANSITIONS_FORCEDISABLED,
            (&value as *const BOOL).cast(),
            size_of::<BOOL>() as u32,
        )
    }
    .is_ok()
}

/// A window Windows no longer animates by itself, until dropped.
pub struct Quiet(HWND);

impl Quiet {
    /// None when Windows refuses (an app run as administrator).
    pub fn new(hwnd: HWND) -> Option<Self> {
        // SAFETY: a number noted on a live window.
        unsafe { SetPropW(hwnd, QUIET_PROPERTY, Some(HANDLE(MARKED as *mut _))) }.ok()?;
        let quiet = Self(hwnd);
        set_transitions_off(hwnd, true).then_some(quiet)
    }
}

impl Drop for Quiet {
    fn drop(&mut self) {
        set_transitions_off(self.0, false);
        // SAFETY: our own property; a stale handle fails harmlessly.
        let _ = unsafe { RemovePropW(self.0, QUIET_PROPERTY) };
    }
}

unsafe extern "system" fn recover_window(hwnd: HWND, _: LPARAM) -> BOOL {
    reveal(hwnd);
    // SAFETY: read-only query of our own property.
    if !unsafe { GetPropW(hwnd, QUIET_PROPERTY) }.is_invalid() {
        drop(Quiet(hwnd));
    }
    true.into()
}

/// Undoes what a crash left on the windows of other apps.
pub fn recover_windows() {
    // SAFETY: the callback only touches windows that carry our properties.
    if let Err(error) = unsafe { EnumWindows(Some(recover_window), LPARAM(0)) } {
        log::debug!("Window enumeration stopped early: {error}");
    }
}
