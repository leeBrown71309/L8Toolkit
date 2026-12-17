//! The stage of the window effects: one transparent window over every screen,
//! the pointer going through it, where another window is drawn live, cut
//! into cells that can each be stretched onto four points.
//!
//! DWM draws the window itself, as it does for the taskbar's previews: no
//! capture, no copy, and a minimised window still has its last picture. The
//! documented previews only allow upright rectangles; the function used here
//! (number 147 of dwmapi.dll, what the shell's own animations use) hands the
//! same preview over as a DirectComposition visual, which takes any shape.
//! It is not documented: see `window_effects::trial`.

use std::ffi::c_void;
use std::mem::transmute;

use windows::core::{w, Interface, HRESULT, PCSTR};
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::DirectComposition::{
    DCompositionCreateDevice3, IDCompositionDesktopDevice, IDCompositionDevice, IDCompositionMatrixTransform3D,
    IDCompositionTarget, IDCompositionVisual, IDCompositionVisual2,
};
use windows::Win32::Graphics::Dwm::{
    DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmUnregisterThumbnail, DWM_THUMBNAIL_PROPERTIES,
    DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_RECTSOURCE, DWM_TNP_VISIBLE,
};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetSystemMetrics, RegisterClassW, SetLayeredWindowAttributes,
    SetWindowPos, ShowWindow, LWA_ALPHA, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};
use windows_numerics::Matrix4x4;

use crate::window_effects::mesh::{projection, span, Point};

/// `DwmpCreateSharedThumbnailVisual`, exported by number only.
const CREATE_SHARED_VISUAL: usize = 147;
type CreateSharedVisual = unsafe extern "system" fn(
    destination: HWND,
    source: HWND,
    flags: u32,
    properties: *const DWM_THUMBNAIL_PROPERTIES,
    device: *mut c_void,
    visual: *mut *mut c_void,
    thumbnail: *mut isize,
) -> HRESULT;
/// The value the shell passes.
const SHARED_VISUAL_FLAGS: u32 = 2;
/// The visual will be turned in space (a property of the same undocumented kind).
const DWM_TNP_ENABLE_3D: u32 = 0x0400_0000;

struct Cell {
    thumbnail: isize,
    transform: IDCompositionMatrixTransform3D,
    /// The part of the window it shows, 0 to 1.
    from: Point,
    to: Point,
    size: (f32, f32),
}

pub struct Stage {
    window: HWND,
    create_visual: CreateSharedVisual,
    device: IDCompositionDesktopDevice,
    /// The same device, as the function wants it and as it makes transforms.
    plain_device: IDCompositionDevice,
    root: IDCompositionVisual2,
    /// Keeps the visuals attached to the window.
    _target: IDCompositionTarget,
    cells: Vec<Cell>,
    origin: (f32, f32),
}

unsafe extern "system" fn stage_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // SAFETY: the default handling, with the arguments Windows gave.
    unsafe { DefWindowProcW(hwnd, message, wparam, lparam) }
}

fn describe(action: &str) -> impl FnOnce(windows::core::Error) -> String + '_ {
    move |error| format!("Cannot {action}: {error}")
}

impl Stage {
    /// Hidden and empty. It belongs to the thread that creates it.
    pub fn new() -> Result<Self, String> {
        // SAFETY: plain creation calls; everything created is owned by the stage.
        unsafe {
            let dwm = GetModuleHandleW(w!("dwmapi.dll")).map_err(describe("find dwmapi.dll"))?;
            let create_visual = GetProcAddress(dwm, PCSTR(CREATE_SHARED_VISUAL as *const u8))
                .ok_or("This Windows has no live visual of a window")?;
            let create_visual: CreateSharedVisual = transmute(create_visual);

            let module: HINSTANCE = GetModuleHandleW(None).map_err(describe("find the app module"))?.into();
            let class = w!("L8WindowEffects");
            let description = WNDCLASSW {
                lpfnWndProc: Some(stage_proc),
                hInstance: module,
                lpszClassName: class,
                ..Default::default()
            };
            // Already registered when the effects are turned on again: the creation below tells.
            RegisterClassW(&description);
            let window = CreateWindowExW(
                WS_EX_TOOLWINDOW
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOPMOST
                    | WS_EX_TRANSPARENT
                    | WS_EX_LAYERED
                    | WS_EX_NOREDIRECTIONBITMAP,
                class,
                w!("L8 window effects"),
                WS_POPUP,
                0,
                0,
                1,
                1,
                None,
                None,
                Some(module),
                None,
            )
            .map_err(describe("create the effects' window"))?;
            Self::compose(window, create_visual).inspect_err(|_| {
                let _ = DestroyWindow(window);
            })
        }
    }

    unsafe fn compose(window: HWND, create_visual: CreateSharedVisual) -> Result<Self, String> {
        // SAFETY: the window was just created on this thread.
        unsafe {
            SetLayeredWindowAttributes(window, COLORREF(0), 255, LWA_ALPHA).map_err(describe("show the effects"))?;
            let device: IDCompositionDesktopDevice =
                DCompositionCreateDevice3(None::<&windows::core::IUnknown>).map_err(describe("compose the effects"))?;
            let plain_device = device.cast().map_err(describe("compose the effects"))?;
            let target =
                device.CreateTargetForHwnd(window, true).map_err(describe("compose on the effects' window"))?;
            let root = device.CreateVisual().map_err(describe("compose the effects"))?;
            target.SetRoot(&root).map_err(describe("compose the effects"))?;
            Ok(Self {
                window,
                create_visual,
                device,
                plain_device,
                root,
                _target: target,
                cells: Vec::new(),
                origin: (0.0, 0.0),
            })
        }
    }

    /// Cuts `source` into cells, live, in place of what was on the stage.
    pub fn load(&mut self, source: HWND, columns: usize, rows: usize) -> Result<(), String> {
        self.clear();
        let size = self.source_size(source)?;
        for row in 0..rows {
            for column in 0..columns {
                match self.create_cell(source, size, (column, columns), (row, rows)) {
                    Ok(cell) => self.cells.push(cell),
                    Err(error) => {
                        self.clear();
                        return Err(error);
                    }
                }
            }
        }
        Ok(())
    }

    fn source_size(&self, source: HWND) -> Result<SIZE, String> {
        // SAFETY: both are windows (DWM checks them); the thumbnail is released right away.
        let size = unsafe {
            let thumbnail = DwmRegisterThumbnail(self.window, source).map_err(describe("draw this window"))?;
            let size = DwmQueryThumbnailSourceSize(thumbnail);
            let _ = DwmUnregisterThumbnail(thumbnail);
            size.map_err(describe("read this window's size"))?
        };
        if size.cx > 1 && size.cy > 1 {
            Ok(size)
        } else {
            Err("This window has no picture".to_string())
        }
    }

    fn create_cell(
        &self,
        source: HWND,
        size: SIZE,
        (column, columns): (usize, usize),
        (row, rows): (usize, usize),
    ) -> Result<Cell, String> {
        let (left, right) = span(size.cx, column, columns);
        let (top, bottom) = span(size.cy, row, rows);
        // One pixel over its right and lower neighbours: the soft edges of
        // two cells side by side would let a hairline of the desktop through.
        let (wide, tall) = ((right + 1).min(size.cx), (bottom + 1).min(size.cy));
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION
                | DWM_TNP_RECTSOURCE
                | DWM_TNP_VISIBLE
                | DWM_TNP_OPACITY
                | DWM_TNP_ENABLE_3D,
            rcDestination: RECT { left: 0, top: 0, right: wide - left, bottom: tall - top },
            rcSource: RECT { left, top, right: wide, bottom: tall },
            opacity: 255,
            fVisible: true.into(),
            ..Default::default()
        };
        let (mut visual, mut thumbnail) = (std::ptr::null_mut(), 0isize);
        // SAFETY: the trial checked the call on this Windows build; the visual
        // handed over is ours to release, which the wrapper does.
        let visual = unsafe {
            (self.create_visual)(
                self.window,
                source,
                SHARED_VISUAL_FLAGS,
                &properties,
                self.plain_device.as_raw(),
                &mut visual,
                &mut thumbnail,
            )
            .ok()
            .map_err(describe("draw this window live"))?;
            if visual.is_null() {
                return Err("Windows gave no picture of this window".to_string());
            }
            IDCompositionVisual2::from_raw(visual)
        };
        let attach = || -> windows::core::Result<IDCompositionMatrixTransform3D> {
            // SAFETY: objects of our own device.
            unsafe {
                let transform = self.plain_device.CreateMatrixTransform3D()?;
                let visual: IDCompositionVisual = visual.cast()?;
                visual.SetEffect(&transform)?;
                self.root.AddVisual(&visual, false, None)?;
                Ok(transform)
            }
        };
        match attach() {
            Ok(transform) => Ok(Cell {
                thumbnail,
                transform,
                from: (left as f32 / size.cx as f32, top as f32 / size.cy as f32),
                to: (right as f32 / size.cx as f32, bottom as f32 / size.cy as f32),
                size: ((right - left) as f32, (bottom - top) as f32),
            }),
            Err(error) => {
                // SAFETY: registered just above.
                let _ = unsafe { DwmUnregisterThumbnail(thumbnail) };
                Err(format!("Cannot place this window's picture: {error}"))
            }
        }
    }

    /// Draws one image: `place` says where each point of the window (0 to 1)
    /// goes on screen.
    pub fn draw(&self, place: impl Fn(f32, f32) -> Point) -> Result<(), String> {
        let at = |u, v| {
            let (x, y) = place(u, v);
            (x - self.origin.0, y - self.origin.1)
        };
        for Cell { transform, from, to, size, .. } in &self.cells {
            let quad = [at(from.0, from.1), at(to.0, from.1), at(to.0, to.1), at(from.0, to.1)];
            let [a, b, c, d] = projection(size.0, size.1, &quad);
            #[rustfmt::skip]
            let matrix = Matrix4x4 {
                M11: a[0], M12: a[1], M13: a[2], M14: a[3],
                M21: b[0], M22: b[1], M23: b[2], M24: b[3],
                M31: c[0], M32: c[1], M33: c[2], M34: c[3],
                M41: d[0], M42: d[1], M43: d[2], M44: d[3],
            };
            // SAFETY: a transform of our own device.
            unsafe { transform.SetMatrix(&matrix) }.map_err(describe("shape the window"))?;
        }
        // SAFETY: our own device.
        unsafe { self.device.Commit() }.map_err(describe("draw the window"))
    }

    /// The stage covers every screen, whichever are plugged in now. Before drawing.
    pub fn cover_screens(&mut self) {
        // SAFETY: plain queries.
        let (left, top) = unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN)) };
        self.origin = (left as f32, top as f32);
    }

    /// Shows the stage right under `above` in the z-order (HWND_TOP and the
    /// like are accepted).
    pub fn show_under(&self, above: HWND) {
        let (left, top) = (self.origin.0 as i32, self.origin.1 as i32);
        // SAFETY: our own window; a stale `above` just fails.
        let shown = unsafe {
            let (width, height) = (GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
            SetWindowPos(self.window, Some(above), left, top, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)
        };
        if let Err(error) = shown {
            log::debug!("Cannot show the window effects: {error}");
        }
    }

    /// Nothing on screen, nothing kept, nothing left to compose.
    pub fn clear(&mut self) {
        // SAFETY: our own window, visuals and thumbnails.
        unsafe {
            let _ = ShowWindow(self.window, SW_HIDE);
            let _ = self.root.RemoveAllVisuals();
            for cell in self.cells.drain(..) {
                let _ = DwmUnregisterThumbnail(cell.thumbnail);
            }
            let _ = self.device.Commit();
        }
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        self.clear();
        // SAFETY: our own window, on its own thread.
        if let Err(error) = unsafe { DestroyWindow(self.window) } {
            log::debug!("Cannot remove the effects' window: {error}");
        }
    }
}
