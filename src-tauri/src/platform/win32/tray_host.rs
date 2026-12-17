//! Receives the icons other apps put in the notification area, for the
//! status area's "background apps" item.
//!
//! Windows has no API to list them. Apps add, change and remove their icon
//! with `Shell_NotifyIcon`, which finds the first top-level window of class
//! "Shell_TrayWnd" and sends it a `WM_COPYDATA`. So this module creates a
//! hidden window of that class and keeps it above Explorer's in the z-order
//! (Explorer raises its taskbar often: ours goes back on top within 100 ms).
//! Every message is passed on to Explorer unchanged, so the taskbar keeps
//! its icons and the app gets Explorer's answer. This is how alternative
//! shells (Cairo, RetroBar) have always done it.
//!
//! When it starts, it broadcasts "TaskbarCreated", the message Explorer sends
//! after a restart: every running app adds its icon again, and so we learn it.
//!
//! The icon handles are drawn into pixels as soon as they arrive: the app
//! may destroy them right after.

use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS,
};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, DrawIconEx,
    FindWindowExW, FindWindowW, GetMessageW, IsWindow, KillTimer, PostMessageW, PostQuitMessage, RegisterClassW,
    RegisterWindowMessageW, SendMessageTimeoutW, SendNotifyMessageW, SetTimer, SetWindowPos, CS_DBLCLKS, DI_NORMAL,
    HICON, HWND_BROADCAST, HWND_TOPMOST, MSG, SMTO_ABORTIFHUNG, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WM_CLOSE,
    WM_COPYDATA, WM_DESTROY, WM_TIMER, WM_USER, WNDCLASSW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};

use super::process::{process_image_path, window_process_id};
use super::tray_protocol::{
    click_parameters, parse, rgba_from_pair, NotifyIconMessage, COPYDATA_NOTIFY_ICON, NIM_ADD, NIM_DELETE, NIM_MODIFY,
    NIM_SETVERSION,
};
use crate::platform::{TrayChangeHandler, TrayClick, TrayIcon};

const TRAY_CLASS: PCWSTR = w!("Shell_TrayWnd");
const ICON_SIZE: i32 = 32;

const RAISE_TIMER: usize = 1;
const RAISE_EVERY: u32 = 100;
/// Changes are sent in batches: animated icons change many times a second.
const FLUSH_TIMER: usize = 2;
const FLUSH_EVERY: u32 = 150;
/// Icons of apps that quit without removing them.
const PRUNE_TIMER: usize = 3;
const PRUNE_EVERY: u32 = 2_000;
const REBROADCAST_TIMER: usize = 4;
const REBROADCAST_DELAY: u32 = 800;
/// Our own "TaskbarCreated" reaches us too: ignored for this long.
const OWN_BROADCAST_ECHO: Duration = Duration::from_secs(2);
/// Explorer answers within this, or is skipped (a hung taskbar must not hang apps).
const FORWARD_TIMEOUT_MS: u32 = 2_000;

const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_LBUTTONUP: u32 = 0x0202;
const WM_LBUTTONDBLCLK: u32 = 0x0203;
const WM_RBUTTONDOWN: u32 = 0x0204;
const WM_RBUTTONUP: u32 = 0x0205;
const WM_CONTEXTMENU: u32 = 0x007b;
const NIN_SELECT: u32 = WM_USER;

static HOST: AtomicIsize = AtomicIsize::new(0);
static EXPLORER_TRAY: AtomicIsize = AtomicIsize::new(0);
static TASKBAR_CREATED: AtomicU32 = AtomicU32::new(0);
static DIRTY: AtomicBool = AtomicBool::new(false);
static ICONS: Mutex<Vec<Record>> = Mutex::new(Vec::new());
static HANDLER: Mutex<Option<TrayChangeHandler>> = Mutex::new(None);
static LAST_BROADCAST: Mutex<Option<Instant>> = Mutex::new(None);

/// What identifies an icon: its owner window and id, or the GUID it chose.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Key {
    Window(isize, u32),
    Guid([u8; 16]),
}

impl Key {
    fn text(&self) -> String {
        match self {
            Key::Window(window, id) => format!("w{window:x}:{id}"),
            Key::Guid(guid) => guid.iter().map(|byte| format!("{byte:02x}")).collect(),
        }
    }
}

struct Record {
    key: Key,
    window: isize,
    id: u32,
    callback: Option<u32>,
    version: u32,
    tooltip: String,
    pixels: Option<Vec<u8>>,
    hidden: bool,
    process: u32,
    executable: Option<String>,
    /// Explorer's own icons (volume, network, battery): the status area has its items.
    system: bool,
}

fn icons() -> std::sync::MutexGuard<'static, Vec<Record>> {
    ICONS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn handle_from_32(value: u32) -> isize {
    // 32-bit handles are sign-extended into 64-bit ones (LongToHandle).
    value as i32 as isize
}

fn hwnd(value: isize) -> HWND {
    HWND(value as *mut core::ffi::c_void)
}

/// Draws an icon over a solid background (0 black, 255 white), BGRA.
unsafe fn draw_on(icon: HICON, background: u8) -> Option<Vec<u8>> {
    let length = (ICON_SIZE * ICON_SIZE * 4) as usize;
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: ICON_SIZE,
            biHeight: -ICON_SIZE,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    // SAFETY: a memory DC and a DIB of our own, released before returning;
    // the pixel buffer is the DIB's, `length` bytes long.
    unsafe {
        let dc = CreateCompatibleDC(None);
        let mut bits = std::ptr::null_mut();
        let bitmap = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0).ok();
        let Some(bitmap) = bitmap.filter(|_| !bits.is_null()) else {
            let _ = DeleteDC(dc);
            return None;
        };
        let previous = SelectObject(dc, bitmap.into());
        std::ptr::write_bytes(bits.cast::<u8>(), background, length);
        let drawn = DrawIconEx(dc, 0, 0, icon, ICON_SIZE, ICON_SIZE, 0, None, DI_NORMAL).is_ok();
        let pixels = std::slice::from_raw_parts(bits.cast::<u8>(), length).to_vec();
        SelectObject(dc, previous);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(dc);
        drawn.then_some(pixels)
    }
}

/// The icon in straight RGBA. Drawn over black and over white, the two give
/// each pixel's opacity (whatever kind of icon it is: alpha, masked, old).
fn render_icon(handle: u32) -> Option<Vec<u8>> {
    let icon = HICON(handle_from_32(handle) as *mut core::ffi::c_void);
    // SAFETY: icon handles are shared across processes; the owner is waiting
    // for this message to return, so its icon is alive while it is drawn.
    let (black, white) = unsafe { (draw_on(icon, 0)?, draw_on(icon, 255)?) };
    Some(rgba_from_pair(&black, &white))
}

fn executable_is_explorer(path: Option<&str>) -> bool {
    path.is_some_and(|path| path.to_lowercase().ends_with("\\explorer.exe"))
}

fn apply(message: &NotifyIconMessage) {
    let key = match message.guid {
        Some(guid) => Key::Guid(guid),
        None => Key::Window(handle_from_32(message.window), message.id),
    };
    let window = handle_from_32(message.window);
    let mut icons = icons();
    let index = icons
        .iter()
        .position(|record| record.key == key || (window != 0 && record.window == window && record.id == message.id));
    match message.command {
        NIM_DELETE => {
            if let Some(index) = index {
                icons.remove(index);
                DIRTY.store(true, Ordering::SeqCst);
            }
        }
        NIM_SETVERSION => {
            if let (Some(index), Some(version)) = (index, message.version) {
                icons[index].version = version;
            }
        }
        NIM_ADD | NIM_MODIFY => {
            let index = match index {
                Some(index) => index,
                None if window != 0 => {
                    let process = window_process_id(hwnd(window));
                    let executable = process_image_path(process);
                    let system = executable_is_explorer(executable.as_deref());
                    icons.push(Record {
                        key: key.clone(),
                        window,
                        id: message.id,
                        callback: None,
                        version: 0,
                        tooltip: String::new(),
                        pixels: None,
                        hidden: false,
                        process,
                        executable,
                        system,
                    });
                    icons.len() - 1
                }
                None => return,
            };
            let record = &mut icons[index];
            if let Some(callback) = message.callback {
                record.callback = Some(callback);
            }
            if let Some(icon) = message.icon {
                if let Some(pixels) = render_icon(icon) {
                    record.pixels = Some(pixels);
                }
            }
            if let Some(tip) = &message.tip {
                record.tooltip = tip.trim().to_string();
            }
            if let Some(hidden) = message.hidden {
                record.hidden = hidden;
            }
            DIRTY.store(true, Ordering::SeqCst);
        }
        _ => {}
    }
}

/// Explorer's own notification window, which gets every message after us.
fn explorer_tray() -> Option<HWND> {
    let cached = EXPLORER_TRAY.load(Ordering::SeqCst);
    // SAFETY: plain handle check.
    if cached != 0 && unsafe { IsWindow(Some(hwnd(cached))) }.as_bool() {
        return Some(hwnd(cached));
    }
    let own = HOST.load(Ordering::SeqCst);
    let mut after: Option<HWND> = None;
    loop {
        // SAFETY: plain window lookups by class name.
        let found = unsafe { FindWindowExW(None, after, TRAY_CLASS, PCWSTR::null()) }.ok()?;
        if found.0 as isize != own {
            EXPLORER_TRAY.store(found.0 as isize, Ordering::SeqCst);
            return Some(found);
        }
        after = Some(found);
    }
}

fn forward(message: u32, wparam: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
    let explorer = explorer_tray()?;
    let mut result = 0usize;
    // SAFETY: passes the message on unchanged; Windows marshals WM_COPYDATA's
    // payload again for the other process.
    let sent = unsafe {
        SendMessageTimeoutW(explorer, message, wparam, lparam, SMTO_ABORTIFHUNG, FORWARD_TIMEOUT_MS, Some(&mut result))
    };
    (sent.0 != 0).then_some(LRESULT(result as isize))
}

/// Puts our window back above Explorer's, where `Shell_NotifyIcon` looks first.
fn keep_on_top(own: HWND) {
    // SAFETY: plain lookup and z-order change of our own hidden window.
    unsafe {
        let first = FindWindowW(TRAY_CLASS, PCWSTR::null()).ok();
        if first != Some(own) {
            let _ = SetWindowPos(own, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }
}

/// Asks every running app to add its icon again (to us, and through us to Explorer).
fn broadcast_taskbar_created() {
    let message = TASKBAR_CREATED.load(Ordering::SeqCst);
    if message == 0 {
        return;
    }
    *LAST_BROADCAST.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
    // SAFETY: a registered broadcast message without parameters.
    let _ = unsafe { SendNotifyMessageW(HWND_BROADCAST, message, WPARAM(0), LPARAM(0)) };
}

fn prune_dead_owners() {
    let mut icons = icons();
    let before = icons.len();
    // SAFETY: plain handle checks.
    icons.retain(|record| unsafe { IsWindow(Some(hwnd(record.window))) }.as_bool());
    if icons.len() != before {
        DIRTY.store(true, Ordering::SeqCst);
    }
}

fn flush() {
    if !DIRTY.swap(false, Ordering::SeqCst) {
        return;
    }
    let shown: Vec<TrayIcon> = icons()
        .iter()
        .filter(|record| !record.hidden && !record.system)
        .filter_map(|record| {
            Some(TrayIcon {
                id: record.key.text(),
                tooltip: record.tooltip.clone(),
                rgba: record.pixels.clone()?,
                width: ICON_SIZE as u32,
                height: ICON_SIZE as u32,
                executable: record.executable.clone(),
            })
        })
        .collect();
    if let Some(handler) = HANDLER.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_ref() {
        handler(shown);
    }
}

unsafe extern "system" fn window_procedure(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_COPYDATA => {
            // SAFETY: Windows passes a valid COPYDATASTRUCT for this message,
            // its payload `cbData` bytes long, alive until we return.
            unsafe {
                let data = &*(lparam.0 as *const COPYDATASTRUCT);
                if data.dwData == COPYDATA_NOTIFY_ICON && !data.lpData.is_null() {
                    let payload = std::slice::from_raw_parts(data.lpData.cast::<u8>(), data.cbData as usize);
                    if let Some(parsed) = parse(payload) {
                        apply(&parsed);
                    }
                }
            }
            // Explorer's answer is the app's answer; without Explorer, "done".
            forward(message, wparam, lparam).unwrap_or(LRESULT(1))
        }
        WM_CLOSE => {
            // SAFETY: destroys our own window; its thread then ends.
            let _ = unsafe { DestroyWindow(window) };
            LRESULT(0)
        }
        WM_DESTROY => {
            HOST.store(0, Ordering::SeqCst);
            icons().clear();
            // SAFETY: ends this thread's message loop.
            unsafe { PostQuitMessage(0) };
            LRESULT(0)
        }
        WM_TIMER => {
            match wparam.0 {
                RAISE_TIMER => keep_on_top(window),
                FLUSH_TIMER => flush(),
                PRUNE_TIMER => prune_dead_owners(),
                REBROADCAST_TIMER => {
                    // SAFETY: stops our own timer.
                    let _ = unsafe { KillTimer(Some(window), REBROADCAST_TIMER) };
                    keep_on_top(window);
                    broadcast_taskbar_created();
                }
                _ => {}
            }
            LRESULT(0)
        }
        _ if message != 0 && message == TASKBAR_CREATED.load(Ordering::SeqCst) => {
            // Explorer restarted and asked apps to add their icons to it: ask
            // again once we are back on top. Our own broadcast comes back too.
            let own_echo = LAST_BROADCAST
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .is_some_and(|sent| sent.elapsed() < OWN_BROADCAST_ECHO);
            if !own_echo {
                EXPLORER_TRAY.store(0, Ordering::SeqCst);
                // SAFETY: a one-shot timer on our own window.
                unsafe { SetTimer(Some(window), REBROADCAST_TIMER, REBROADCAST_DELAY, None) };
            }
            LRESULT(0)
        }
        // Everything else meant for the taskbar (app bars, icon positions) goes to Explorer.
        _ if message >= WM_USER => {
            // SAFETY: default handling when Explorer is not there.
            forward(message, wparam, lparam)
                .unwrap_or_else(|| unsafe { DefWindowProcW(window, message, wparam, lparam) })
        }
        // SAFETY: default handling for a window of ours.
        _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
    }
}

/// Starts receiving the notification-area icons; `on_change` gets them all
/// after each change (in batches, on the tray thread).
pub fn start_tray_host(on_change: TrayChangeHandler) -> Result<(), String> {
    if HOST.load(Ordering::SeqCst) != 0 {
        return Ok(());
    }
    *HANDLER.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(on_change);
    thread::Builder::new()
        .name("tray-host".into())
        .spawn(|| {
            // SAFETY: the window lives on this thread, which pumps its
            // messages until the app ends.
            unsafe {
                TASKBAR_CREATED.store(RegisterWindowMessageW(w!("TaskbarCreated")), Ordering::SeqCst);
                let instance = GetModuleHandleW(None).unwrap_or_default();
                let class = WNDCLASSW {
                    style: CS_DBLCLKS,
                    lpfnWndProc: Some(window_procedure),
                    hInstance: instance.into(),
                    lpszClassName: TRAY_CLASS,
                    ..Default::default()
                };
                RegisterClassW(&class);
                let created = CreateWindowExW(
                    WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                    TRAY_CLASS,
                    w!(""),
                    WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    Some(instance.into()),
                    None,
                );
                let window = match created {
                    Ok(window) => window,
                    Err(error) => return log::warn!("Background apps unavailable: no tray window ({error})"),
                };
                // Some apps look for this child to place their balloons.
                let _ = CreateWindowExW(
                    Default::default(),
                    w!("Static"),
                    w!("TrayNotifyWnd"),
                    WS_CHILD,
                    0,
                    0,
                    0,
                    0,
                    Some(window),
                    None,
                    Some(instance.into()),
                    None,
                );
                HOST.store(window.0 as isize, Ordering::SeqCst);
                keep_on_top(window);
                SetTimer(Some(window), RAISE_TIMER, RAISE_EVERY, None);
                SetTimer(Some(window), FLUSH_TIMER, FLUSH_EVERY, None);
                SetTimer(Some(window), PRUNE_TIMER, PRUNE_EVERY, None);
                broadcast_taskbar_created();

                let mut message = MSG::default();
                while GetMessageW(&mut message, None, 0, 0).as_bool() {
                    DispatchMessageW(&message);
                }
            }
        })
        .map(|_| ())
        .map_err(|error| format!("Cannot start the tray host: {error}"))
}

/// Stops receiving the icons: our window goes, `Shell_NotifyIcon` finds
/// Explorer's again (which has every icon: it got them all through us).
pub fn stop_tray_host() {
    let window = HOST.load(Ordering::SeqCst);
    if window != 0 {
        // SAFETY: asks our own window to close on its own thread.
        let _ = unsafe { PostMessageW(Some(hwnd(window)), WM_CLOSE, WPARAM(0), LPARAM(0)) };
    }
}

/// Passes a click on an icon to its app, as Explorer would: the app then
/// opens its window or its own menu (at the pointer, `x`/`y` in screen pixels).
pub fn click_tray_icon(id: &str, click: TrayClick, x: i32, y: i32) -> Result<(), String> {
    let (window, icon_id, callback, version, process) = {
        let icons = icons();
        let record = icons.iter().find(|record| record.key.text() == id).ok_or("This icon is gone")?;
        let callback = record.callback.ok_or("This icon takes no clicks")?;
        (record.window, record.id, callback, record.version, record.process)
    };
    // A menu closes on a click elsewhere only while its window is in front.
    // Explorer can put an app in front; the click reached our page (a
    // window that never takes the focus), so Windows would refuse the app:
    // put its window in front first, as Explorer does, then let it act.
    super::window::force_foreground(window);
    // SAFETY: plain permission grant and messages to a live window.
    unsafe {
        let _ = AllowSetForegroundWindow(process);
        let send = |event: u32| {
            let (wparam, lparam) = click_parameters(version, icon_id, event, x, y);
            let _ = SendNotifyMessageW(hwnd(window), callback, WPARAM(wparam), LPARAM(lparam));
        };
        match click {
            TrayClick::Left => {
                send(WM_LBUTTONDOWN);
                send(WM_LBUTTONUP);
                if version >= 3 {
                    send(NIN_SELECT);
                }
            }
            TrayClick::Right => {
                send(WM_RBUTTONDOWN);
                send(WM_RBUTTONUP);
                if version >= 3 {
                    send(WM_CONTEXTMENU);
                }
            }
            TrayClick::Double => {
                send(WM_LBUTTONDBLCLK);
                send(WM_LBUTTONUP);
            }
        }
    }
    Ok(())
}
