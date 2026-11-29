//! Placeholder implementations for platforms that are not supported yet.
//! They fail loudly (returning errors) instead of silently doing nothing.

use super::{DisplayInfo, DropZoneHandler, FolderChangeHandler, HookEvent, InstalledApp, PressedModifiers, MediaArtwork, MediaCommand, MediaSnapshot, ScreenRect, ShellVerb};

const UNSUPPORTED: &str = "This feature is not implemented on this platform yet";

fn unsupported<T>() -> Result<T, String> {
    Err(UNSUPPORTED.to_string())
}

pub struct ComApartment;

pub struct MediaSessions;

impl MediaSessions {
    pub fn connect() -> Result<Self, String> {
        unsupported()
    }

    pub fn snapshot(&self) -> Result<Option<MediaSnapshot>, String> {
        unsupported()
    }

    pub fn artwork(&self) -> Result<Option<MediaArtwork>, String> {
        unsupported()
    }

    pub fn send(&self, _command: MediaCommand) -> Result<(), String> {
        unsupported()
    }
}

pub type KeyHandler = Box<dyn Fn(HookEvent) -> bool + Send + Sync>;

pub struct KeyboardHook;

pub fn install_keyboard_hook(_handler: KeyHandler) -> Result<KeyboardHook, String> {
    unsupported()
}

pub fn pressed_modifiers() -> PressedModifiers {
    PressedModifiers::default()
}

pub fn caps_lock_on() -> bool {
    false
}

pub fn type_replacing(_erase: u32, _character: char) -> Result<(), String> {
    unsupported()
}

pub fn show_without_activation(_handle: isize) {}

pub fn system_prefers_light() -> bool {
    false
}

pub fn foreground_window_class() -> String {
    String::new()
}

pub struct LoopbackCapture;

impl LoopbackCapture {
    pub fn open() -> Result<Self, String> {
        unsupported()
    }

    pub fn sample_rate(&self) -> u32 {
        0
    }

    pub fn read_mono(&mut self, _output: &mut Vec<f32>) -> Result<(), String> {
        unsupported()
    }

    pub fn default_device_changed(&self) -> bool {
        false
    }
}

pub fn enter_com() -> ComApartment {
    ComApartment
}

pub fn enumerate_installed_apps() -> Result<Vec<InstalledApp>, String> {
    unsupported()
}

pub fn extract_icon_rgba(_target: &str, _size: i32) -> Result<(Vec<u8>, u32, u32), String> {
    unsupported()
}

pub fn shell_open(_target: &str, _verb: ShellVerb) -> Result<(), String> {
    unsupported()
}

pub fn reveal_in_file_manager(_path: &str) -> Result<(), String> {
    unsupported()
}

pub fn lock_workstation() -> Result<(), String> {
    unsupported()
}

pub fn show_properties(_path: &str) -> Result<(), String> {
    unsupported()
}

pub fn open_with_dialog(_path: &str) -> Result<(), String> {
    unsupported()
}

pub fn move_to_recycle_bin(_path: &str) -> Result<(), String> {
    unsupported()
}

pub fn copy_files_to_clipboard(_paths: &[String]) -> Result<(), String> {
    unsupported()
}

pub fn watch_clipboard(_handler: crate::platform::ClipboardHandler) -> Result<(), String> {
    unsupported()
}

pub fn write_clipboard_text(_text: &str) -> Result<(), String> {
    unsupported()
}

pub fn write_clipboard_image(_dib: &[u8], _png: &[u8]) -> Result<(), String> {
    unsupported()
}

pub fn mark_own_clipboard_write() {}

pub fn start_drag_files(_paths: &[String]) -> Result<(), String> {
    unsupported()
}

pub fn start_drag_text(_text: &str) -> Result<(), String> {
    unsupported()
}

pub fn protect_for_user(_bytes: &[u8]) -> Result<Vec<u8>, String> {
    unsupported()
}

pub fn unprotect_for_user(_bytes: &[u8]) -> Result<Vec<u8>, String> {
    unsupported()
}

/// UTC here: other platforms are not supported yet.
pub fn local_minutes_of_day() -> u32 {
    let seconds = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_secs());
    ((seconds / 60) % (24 * 60)) as u32
}

pub fn list_displays() -> Result<Vec<DisplayInfo>, String> {
    Err(UNSUPPORTED.to_string())
}

pub fn ddc_capabilities(_gdi_name: &str) -> Result<String, String> {
    Err(UNSUPPORTED.to_string())
}

pub fn ddc_get(_gdi_name: &str, _code: u8) -> Result<(u32, u32), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn ddc_set(_gdi_name: &str, _code: u8, _value: u32) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn internal_brightness() -> Result<Option<u8>, String> {
    Ok(None)
}

pub fn set_internal_brightness(_percent: u8) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn turn_off_displays() -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn watch_folders(_folders: Vec<std::path::PathBuf>, _handler: FolderChangeHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn start_drop_zone(_handler: DropZoneHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn show_drop_zone(_x: i32, _y: i32, _width: i32, _height: i32) {}

pub fn raise_drop_zone() {}

pub fn hide_drop_zone() {}

pub fn left_button_down() -> bool {
    false
}

pub fn open_in_terminal(_directory: &str) -> Result<(), String> {
    unsupported()
}

pub fn send_paste_shortcut() -> Result<(), String> {
    unsupported()
}

pub fn extract_file_preview_rgba(_path: &str, _size: i32) -> Result<(Vec<u8>, u32, u32), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn extract_thumbnail_rgba(_path: &str, _size: i32) -> Result<(Vec<u8>, u32, u32), String> {
    unsupported()
}

pub fn capture_screen_rgba(_rect: ScreenRect) -> Result<(Vec<u8>, u32, u32), String> {
    unsupported()
}

pub fn desktop_wallpaper_path() -> Option<String> {
    None
}

pub fn system_accent_color() -> Option<String> {
    None
}

pub fn system_primary_language() -> Option<u16> {
    None
}

pub fn foreground_window() -> isize {
    0
}

pub fn restore_foreground(_handle: isize) {}

pub fn force_foreground(_handle: isize) {}

pub fn cursor_position() -> Option<(i32, i32)> {
    None
}

pub fn fullscreen_foreground_rect(_own_window: isize) -> Option<ScreenRect> {
    None
}
