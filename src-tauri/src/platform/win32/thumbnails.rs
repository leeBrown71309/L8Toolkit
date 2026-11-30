//! Live window previews: DWM draws another window's content, scaled, into a
//! rectangle of one of ours (the same mechanism as the taskbar's previews).
//! The thumbnail sits above our page, which draws the card around it.

use std::mem::size_of;

use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
    DWMWA_EXTENDED_FRAME_BOUNDS, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION,
    DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE,
};
use windows::Win32::UI::WindowsAndMessaging::{GetWindowPlacement, IsIconic, WINDOWPLACEMENT};

use crate::platform::ScreenRect;

fn hwnd(handle: isize) -> HWND {
    HWND(handle as *mut core::ffi::c_void)
}

/// Starts drawing `source` into `destination` (hidden until placed).
pub fn register_thumbnail(destination: isize, source: isize) -> Result<isize, String> {
    // SAFETY: both handles are windows; DWM validates them.
    unsafe { DwmRegisterThumbnail(hwnd(destination), hwnd(source)) }
        .map_err(|error| format!("No live preview: {error}"))
}

/// Places a thumbnail in its window's client area (physical pixels).
pub fn place_thumbnail(thumbnail: isize, rect: ScreenRect) -> Result<(), String> {
    let (left, top, right, bottom) = rect;
    let properties = DWM_THUMBNAIL_PROPERTIES {
        dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY,
        rcDestination: RECT { left, top, right, bottom },
        opacity: 255,
        fVisible: true.into(),
        fSourceClientAreaOnly: false.into(),
        ..Default::default()
    };
    // SAFETY: the properties live through the call.
    unsafe { DwmUpdateThumbnailProperties(thumbnail, &properties) }
        .map_err(|error| format!("Cannot place a preview: {error}"))
}

pub fn unregister_thumbnail(thumbnail: isize) {
    // SAFETY: an id from DwmRegisterThumbnail; a stale one is refused harmlessly.
    if let Err(error) = unsafe { DwmUnregisterThumbnail(thumbnail) } {
        log::debug!("Cannot remove a preview: {error}");
    }
}

/// A window's visible size (without its invisible resize borders). A
/// minimised window reports its normal size: DWM still draws its last image.
pub fn window_frame_size(handle: isize) -> Option<(i32, i32)> {
    // SAFETY: read-only queries writing into locals of the right size.
    if unsafe { IsIconic(hwnd(handle)) }.as_bool() {
        let mut placement = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        unsafe { GetWindowPlacement(hwnd(handle), &mut placement) }.ok()?;
        let normal = placement.rcNormalPosition;
        let (width, height) = (normal.right - normal.left, normal.bottom - normal.top);
        return (width > 0 && height > 0).then_some((width, height));
    }
    let mut rect = RECT::default();
    // SAFETY: writes a RECT into a local of the right size.
    unsafe {
        DwmGetWindowAttribute(
            hwnd(handle),
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&mut rect as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        )
    }
    .ok()?;
    let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
    (width > 0 && height > 0).then_some((width, height))
}
