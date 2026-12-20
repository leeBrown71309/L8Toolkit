//! Windows implementation of the platform layer.

mod admin_task;
mod alert_sound;
mod app_windows;
mod apps;
mod bluetooth;
mod clipboard;
mod com;
mod desktop_level;
mod displays;
mod drop_zone;
mod elevation;
mod file_actions;
mod flash_watch;
mod folder_watch;
mod icons;
mod input;
mod jump_lists;
mod keyboard;
mod locale;
mod loopback;
mod media;
mod network;
mod packages;
mod pipes;
mod power;
mod process;
mod quick_settings;
mod quiet_hours;
mod radio_manager;
mod screen;
mod screen_tint;
mod shell;
mod sign_in_task;
mod sound;
mod system_colors;
mod system_glance;
mod taskbar;
mod thumbnails;
mod tray_host;
mod tray_protocol;
mod version;
mod virtual_desktops;
mod vitals;
mod volume;
mod window;
mod window_effects;

pub use admin_task::{admin_task_runs, register_admin_task, remove_admin_task, run_admin_task};
pub use alert_sound::play_notification_sound;
pub use app_windows::{activate_window, close_window, is_minimized, list_app_windows, minimize_window, window_process};
pub use apps::enumerate_installed_apps;
pub use bluetooth::{bluetooth_snapshot, set_bluetooth, watch_bluetooth};
pub use clipboard::{
    mark_own_clipboard_write, protect_for_user, start_drag_files, start_drag_text, unprotect_for_user, watch_clipboard,
    write_clipboard_image, write_clipboard_text,
};
pub use com::enter_com;
pub use desktop_level::{desktop_icons_visible, set_desktop_icons_visible, settle_on_desktop};
pub use displays::{
    ddc_capabilities, ddc_get, ddc_set, internal_brightness, list_displays, set_internal_brightness, turn_off_displays,
    watch_brightness, BrightnessWatch,
};
pub use drop_zone::{hide_drop_zone, raise_drop_zone, show_drop_zone, start_drop_zone, DropZone};
pub use elevation::{
    foreground_is_elevated, free_console, run_elevated_and_wait, running_elevated, user_sid, window_is_elevated,
};
pub use file_actions::{
    copy_files_to_clipboard, move_to_recycle_bin, open_in_terminal, open_with_dialog, show_properties,
};
pub use flash_watch::start_flash_watch;
pub use folder_watch::watch_folders;
pub use icons::{extract_file_preview_rgba, extract_icon_rgba, extract_thumbnail_rgba};
pub use input::{send_paste_shortcut, send_system_shortcut};
pub use jump_lists::{
    known_folder_roots, launch_shell_target, process_package_app_id, read_custom_destinations, read_dest_list,
    window_app_id,
};
pub use keyboard::{
    caps_lock_on, delegate_elevated_keys, install_keyboard_hook, judge_forwarded, pressed_modifiers, type_replacing,
    KeyHandler, KeyboardHook,
};
pub use locale::system_primary_language;
pub use loopback::LoopbackCapture;
pub use media::MediaSessions;
pub use network::{connect_wifi, disconnect_wifi, network_snapshot, set_wifi_radio, watch_network, wifi_networks};
pub use packages::package_location;
pub use pipes::{create_pipe, open_pipe, pipe_peer_path, wait_for_peer};
pub use power::{power_status, set_power_mode};
pub use quick_settings::{
    next_keyboard_layout, project_screen, quick_settings, set_airplane_mode, set_do_not_disturb, set_hotspot,
};
pub use screen::{capture_screen_rgba, capture_screen_scaled_rgba, desktop_wallpaper_path};
pub use screen_tint::set_screen_tint;
pub use shell::{lock_workstation, reveal_in_file_manager, shell_open};
pub use sign_in_task::{disable_sign_in_task, enable_sign_in_task};
pub use sound::{
    audio_apps, set_app_mute, set_app_volume, set_default_audio_device, set_endpoint_mute, set_endpoint_volume,
    sound_levels, sound_snapshot, watch_sound,
};
pub use system_colors::{system_accent_color, system_prefers_light};
pub use system_glance::{battery_status, memory_load, uptime_ms, user_display_name};
pub use taskbar::{
    erase_primary_taskbar, erase_secondary_taskbars, primary_taskbar_erased, primary_taskbar_handle, release_edge,
    reserve_bottom_edge, secondary_taskbars_erased, set_taskbar_auto_hide, taskbar_auto_hides, wait_for_taskbar,
};
pub use thumbnails::{place_thumbnail, register_thumbnail, unregister_thumbnail, window_frame_size};
pub use tray_host::{click_tray_icon, start_tray_host, stop_tray_host};
pub use version::windows_build;
pub use virtual_desktops::virtual_desktops;
pub use vitals::{drives, memory_usage, network_totals, processor_times, GpuMeter};
pub use volume::{change_master_volume, master_volume, toggle_master_mute};
pub use window::{
    cursor_position, force_foreground, foreground_window, foreground_window_class, fullscreen_foreground_rect,
    left_button_down, local_minutes_of_day, raise_window, remove_window_frame, restore_foreground,
    show_without_activation, wait_for_process_exit, window_screen,
};
pub use window_effects::{recover_windows, WindowEffects};
