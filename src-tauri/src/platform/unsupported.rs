//! Placeholder implementations for platforms that are not supported yet.
//! They fail loudly (returning errors) instead of silently doing nothing.

use super::{
    DisplayInfo, DropZoneHandler, FolderChangeHandler, InstalledApp, KeyStroke, KeyVerdict, MediaArtwork, MediaCommand,
    MediaSnapshot, PressedModifiers, ScreenRect, ShellVerb,
};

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

pub type KeyHandler = Box<dyn Fn(KeyStroke) -> KeyVerdict + Send + Sync>;

pub struct KeyboardHook;

pub fn install_keyboard_hook(_handler: KeyHandler) -> Result<KeyboardHook, String> {
    unsupported()
}

pub fn pressed_modifiers() -> PressedModifiers {
    PressedModifiers::default()
}

pub fn delegate_elevated_keys(_delegated: bool) {}

pub fn judge_forwarded(_stroke: KeyStroke, _modifiers: PressedModifiers) -> KeyVerdict {
    KeyVerdict::Pass
}

pub fn window_is_elevated(_handle: isize) -> bool {
    false
}

pub fn foreground_is_elevated() -> bool {
    false
}

pub fn running_elevated() -> bool {
    false
}

pub fn user_sid() -> Result<String, String> {
    unsupported()
}

pub fn run_elevated_and_wait(_arguments: &str) -> Result<u32, String> {
    unsupported()
}

pub fn register_admin_task(_product: &str, _executable: &str, _arguments: &str, _sid: &str) -> Result<(), String> {
    unsupported()
}

pub fn remove_admin_task(_product: &str) -> Result<(), String> {
    unsupported()
}

pub fn run_admin_task(_product: &str) -> Result<(), String> {
    unsupported()
}

pub fn admin_task_runs(_product: &str, _executable: &str, _arguments: &str) -> bool {
    false
}

pub fn free_console() {}

pub fn create_pipe(_name: &str, _incoming: bool) -> Result<std::fs::File, String> {
    unsupported()
}

pub fn wait_for_peer(_pipe: &std::fs::File) -> Result<(), String> {
    unsupported()
}

pub fn open_pipe(_name: &str, _write: bool) -> Result<std::fs::File, String> {
    unsupported()
}

pub fn pipe_peer_path(_pipe: &std::fs::File, _server_side: bool) -> Option<String> {
    None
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
    let seconds =
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_secs());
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

pub struct BrightnessWatch;

pub fn watch_brightness(_changed: Box<dyn Fn(u8) + Send>) -> Result<BrightnessWatch, String> {
    unsupported()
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

/// No native drop windows on this platform yet.
#[derive(Clone)]
pub struct DropZone;

impl DropZone {
    pub fn start(_thread_name: &str, _handler: DropZoneHandler) -> Result<Self, String> {
        unsupported()
    }

    pub fn show(&self, _x: i32, _y: i32, _width: i32, _height: i32) {}

    pub fn raise(&self) {}

    pub fn hide(&self) {}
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

pub fn capture_screen_scaled_rgba(_rect: ScreenRect, _width: i32, _height: i32) -> Result<(Vec<u8>, u32, u32), String> {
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

pub fn raise_window(_handle: isize) {}

pub fn settle_on_desktop(_handle: isize) -> bool {
    false
}

pub fn desktop_icons_visible() -> Option<bool> {
    None
}

pub fn set_desktop_icons_visible(_visible: bool) -> Result<(), String> {
    unsupported()
}

pub fn remove_window_frame(_handle: isize) {}

/// No taskbar to give back here: the guard has nothing to wait for.
pub fn wait_for_process_exit(_pid: u32) -> bool {
    false
}

pub fn window_screen(_handle: isize) -> Option<ScreenRect> {
    None
}

pub fn cursor_position() -> Option<(i32, i32)> {
    None
}

pub fn fullscreen_foreground_rect(_own_window: isize) -> Option<ScreenRect> {
    None
}

pub fn list_app_windows(_own_process: u32, _own_shown: &[isize]) -> Vec<crate::platform::AppWindow> {
    Vec::new()
}

/// Windows that ask for attention are not watched here.
pub fn start_flash_watch() {}

pub fn activate_window(_handle: isize) {}

pub fn minimize_window(_handle: isize) {}

pub fn close_window(_handle: isize) {}

pub fn window_process(_handle: isize) -> u32 {
    0
}

pub fn wait_for_taskbar(_timeout: std::time::Duration) {}

/// Login items start the app there.
pub fn enable_sign_in_task(_product_name: &str, _executable: &str, _argument: &str) -> Result<(), String> {
    unsupported()
}

pub fn disable_sign_in_task(_product_name: &str) -> Result<(), String> {
    Ok(())
}

pub fn primary_taskbar_handle() -> isize {
    0
}

pub fn taskbar_auto_hides() -> bool {
    false
}

pub fn set_taskbar_auto_hide(_auto_hide: bool) {}

pub fn primary_taskbar_erased() -> bool {
    false
}

pub fn erase_primary_taskbar(_erased: bool) {}

pub fn secondary_taskbars_erased() -> bool {
    true
}

pub fn erase_secondary_taskbars(_erased: bool) {}

pub fn reserve_bottom_edge(_window: isize, _monitor: ScreenRect, _height: i32) -> Result<ScreenRect, String> {
    unsupported()
}

pub fn release_edge(_window: isize) {}

pub fn window_app_id(_handle: isize) -> Option<String> {
    None
}

pub fn process_package_app_id(_process_id: u32) -> Option<String> {
    None
}

pub fn package_location(_family: &str) -> Option<String> {
    None
}

pub fn known_folder_roots() -> Vec<(String, String)> {
    Vec::new()
}

pub fn read_dest_list(_path: &std::path::Path) -> Result<Vec<u8>, String> {
    unsupported()
}

pub fn read_custom_destinations(_path: &std::path::Path) -> Result<Vec<crate::platform::RawJumpCategory>, String> {
    unsupported()
}

pub fn launch_shell_target(_target: &str, _arguments: &str, _working_directory: &str) -> Result<(), String> {
    unsupported()
}

pub fn register_thumbnail(_destination: isize, _source: isize) -> Result<isize, String> {
    unsupported()
}

pub fn place_thumbnail(_thumbnail: isize, _rect: ScreenRect) -> Result<(), String> {
    unsupported()
}

pub fn unregister_thumbnail(_thumbnail: isize) {}

pub fn window_frame_size(_handle: isize) -> Option<(i32, i32)> {
    None
}

/// No notification sound on this platform yet.
pub fn play_notification_sound() {}

pub fn send_system_shortcut(_shortcut: crate::platform::SystemShortcut) -> Result<(), String> {
    unsupported()
}

pub fn virtual_desktops() -> crate::platform::VirtualDesktops {
    crate::platform::VirtualDesktops { names: vec![None], current: 0 }
}

pub fn master_volume() -> Result<crate::platform::VolumeState, String> {
    unsupported()
}

pub fn change_master_volume(_delta: f32) -> Result<crate::platform::VolumeState, String> {
    unsupported()
}

pub fn toggle_master_mute() -> Result<crate::platform::VolumeState, String> {
    unsupported()
}

pub fn battery_status() -> Option<crate::platform::BatteryStatus> {
    None
}

pub fn power_status() -> Option<crate::platform::PowerStatus> {
    None
}

pub fn set_power_mode(_mode: crate::platform::PowerMode) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn watch_bluetooth(_on_change: crate::platform::BluetoothChangeHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn bluetooth_snapshot() -> crate::platform::BluetoothSnapshot {
    crate::platform::BluetoothSnapshot::default()
}

pub fn set_bluetooth(_on: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn quick_settings(_wanted: crate::platform::QuickWanted) -> crate::platform::QuickSettings {
    crate::platform::QuickSettings::default()
}

pub fn set_screen_tint(_warmth: Option<f32>) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_airplane_mode(_on: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_do_not_disturb(_on: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_hotspot(_on: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn next_keyboard_layout() -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn project_screen(_mode: crate::platform::ProjectionMode) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn start_tray_host(_on_change: crate::platform::TrayChangeHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn stop_tray_host() {}

pub fn click_tray_icon(_id: &str, _click: crate::platform::TrayClick, _x: i32, _y: i32) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn network_snapshot() -> crate::platform::NetworkSnapshot {
    crate::platform::NetworkSnapshot::default()
}

pub fn wifi_networks(_adapter: Option<&str>, _scan: bool) -> crate::platform::WifiScan {
    crate::platform::WifiScan::default()
}

pub fn connect_wifi(_adapter: Option<&str>, _ssid: &str) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn disconnect_wifi(_adapter: Option<&str>) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_wifi_radio(_adapter: Option<&str>, _on: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn watch_network(_on_change: crate::platform::NetworkChangeHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn sound_snapshot() -> crate::platform::SoundSnapshot {
    crate::platform::SoundSnapshot::default()
}

pub fn sound_levels() -> (Option<crate::platform::AudioEndpoint>, Option<crate::platform::AudioEndpoint>) {
    (None, None)
}

pub fn watch_sound(_on_change: crate::platform::SoundChangeHandler) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_endpoint_volume(_flow: crate::platform::AudioFlow, _volume: f32) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_endpoint_mute(_flow: crate::platform::AudioFlow, _muted: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_default_audio_device(_id: &str) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn audio_apps() -> Vec<crate::platform::AppAudio> {
    Vec::new()
}

pub fn set_app_volume(_id: &str, _volume: f32) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn set_app_mute(_id: &str, _muted: bool) -> Result<(), String> {
    Err(UNSUPPORTED.to_string())
}

pub fn memory_load() -> Option<u8> {
    None
}

pub fn processor_times() -> Option<crate::platform::ProcessorTimes> {
    None
}

pub fn memory_usage() -> Option<crate::platform::MemoryUsage> {
    None
}

pub fn network_totals() -> Option<crate::platform::NetworkTotals> {
    None
}

pub fn drives() -> Vec<crate::platform::DriveUsage> {
    Vec::new()
}

/// Not read on this system: nothing ever makes one.
pub enum GpuMeter {}

impl GpuMeter {
    pub fn open() -> Option<Self> {
        None
    }

    pub fn read(&self) -> Option<f32> {
        match *self {}
    }
}

pub fn uptime_ms() -> u64 {
    0
}

pub fn user_display_name() -> Option<String> {
    std::env::var("USER").ok()
}

pub fn windows_build() -> String {
    String::new()
}

pub fn is_minimized(_handle: isize) -> bool {
    false
}

pub fn recover_windows() {}

/// The window effects only exist on Windows: nothing ever makes one.
pub enum WindowEffects {}

impl WindowEffects {
    pub fn start(
        _host: crate::window_effects::EffectsHost,
        _options: crate::window_effects::EffectOptions,
    ) -> Result<Self, String> {
        Err(UNSUPPORTED.to_string())
    }

    pub fn minimize(&self, _window: isize) {
        match *self {}
    }

    pub fn restore(&self, _window: isize) {
        match *self {}
    }

    pub fn set_options(&self, _options: crate::window_effects::EffectOptions) {
        match *self {}
    }
}
