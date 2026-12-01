use std::ffi::c_void;

use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject,
    SetBrushOrgEx, SetStretchBltMode, StretchBlt, CAPTUREBLT, HALFTONE, HGDIOBJ, ROP_CODE, SRCCOPY,
};
use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};

use super::icons::read_bitmap_pixels;
use crate::platform::ScreenRect;

const MAX_PATH_LENGTH: usize = 260;

/// Copies a rectangle of the screen (physical pixels) as RGBA.
pub fn capture_screen_rgba(rect: ScreenRect) -> Result<(Vec<u8>, u32, u32), String> {
    let (left, top, right, bottom) = rect;
    let (width, height) = (right - left, bottom - top);
    if width <= 0 || height <= 0 {
        return Err("Empty capture area".to_string());
    }
    // SAFETY: every GDI object created here is selected out and released.
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let previous = SelectObject(memory, HGDIOBJ(bitmap.0));
        // CAPTUREBLT includes layered windows, like what the user actually sees.
        let copied = BitBlt(memory, 0, 0, width, height, Some(screen), left, top, ROP_CODE(SRCCOPY.0 | CAPTUREBLT.0));
        SelectObject(memory, previous);
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);

        let pixels = copied
            .map_err(|error| format!("Cannot capture the screen: {error}"))
            .and_then(|_| read_bitmap_pixels(bitmap));
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        pixels
    }
}

/// Copies a rectangle of the screen (physical pixels) shrunk to `width` x
/// `height`, as opaque RGBA. GDI averages the pixels while copying
/// (HALFTONE), so a whole screen comes back small in a few milliseconds,
/// without ever holding it at full size.
pub fn capture_screen_scaled_rgba(
    rect: ScreenRect,
    width: i32,
    height: i32,
) -> Result<(Vec<u8>, u32, u32), String> {
    let (left, top, right, bottom) = rect;
    let (source_width, source_height) = (right - left, bottom - top);
    if source_width <= 0 || source_height <= 0 || width <= 0 || height <= 0 {
        return Err("Empty capture area".to_string());
    }
    // SAFETY: every GDI object created here is selected out and released.
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let previous = SelectObject(memory, HGDIOBJ(bitmap.0));
        SetStretchBltMode(memory, HALFTONE);
        // Required after choosing HALFTONE, or the pattern is misaligned.
        let _ = SetBrushOrgEx(memory, 0, 0, None);
        let copied = StretchBlt(
            memory,
            0,
            0,
            width,
            height,
            Some(screen),
            left,
            top,
            source_width,
            source_height,
            ROP_CODE(SRCCOPY.0 | CAPTUREBLT.0),
        );
        SelectObject(memory, previous);
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);

        let pixels = if copied.as_bool() {
            read_bitmap_pixels(bitmap)
        } else {
            Err("Cannot capture the screen".to_string())
        };
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        // The screen is opaque: whatever GDI left in the alpha byte means nothing.
        pixels.map(|(mut rgba, width, height)| {
            rgba.as_chunks_mut::<4>().0.iter_mut().for_each(|pixel| pixel[3] = u8::MAX);
            (rgba, width, height)
        })
    }
}

/// Path of the current desktop wallpaper image, if any.
pub fn desktop_wallpaper_path() -> Option<String> {
    let mut buffer = [0u16; MAX_PATH_LENGTH];
    // SAFETY: the buffer length is passed along with the pointer.
    let read = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buffer.len() as u32,
            Some(buffer.as_mut_ptr() as *mut c_void),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    read.ok()?;
    let length = buffer.iter().position(|&unit| unit == 0).unwrap_or(buffer.len());
    let path = String::from_utf16_lossy(&buffer[..length]);
    (!path.is_empty() && std::path::Path::new(&path).exists()).then_some(path)
}
