//! L8 Toolkit: a tray app hosting small widgets inside a virtual notch at the
//! top of the screen. The first widget is Spotlight (search apps, files, the
//! web, and quick calculations).

mod actions;
mod admin_helper;
mod appearance;
mod audio;
mod autostart;
mod backdrop;
mod brightness_bar;
mod commands;
mod desktop;
mod displays;
mod dock;
mod fullscreen_pause;
mod hotkey;
mod i18n;
mod icons;
mod indexer;
mod json_file;
mod lyrics;
mod media;
mod notch;
mod platform;
mod quick_accent;
mod recents;
mod search;
mod settings;
mod settings_sync;
mod settings_window;
mod start;
mod start_image;
mod status;
mod status_area;
mod timer;
mod tray;
mod updates;
mod usage;
mod weather;
mod web_client;
mod webview_memory;
mod window_effects;

use std::error::Error;

use tauri::{AppHandle, Manager, RunEvent};

use crate::audio::AudioVisualizer;
use crate::backdrop::WallpaperCache;
use crate::fullscreen_pause::FullscreenPause;
use crate::hotkey::HotkeyState;
use crate::icons::IconService;
use crate::media::MediaService;
use crate::notch::NotchController;
use crate::quick_accent::QuickAccentService;
use crate::recents::RecentsService;
use crate::search::SearchService;
use crate::settings::SettingsStore;
use crate::timer::TimerService;
use crate::updates::UpdateService;
use crate::usage::UsageStore;

const SETTINGS_FILE_NAME: &str = "settings.json";
const USAGE_FILE_NAME: &str = "usage.json";
const RECENTS_FOLDER_NAME: &str = "recents";
const DISPLAYS_FOLDER_NAME: &str = "displays";
const TOGGLE_SEARCH_ARGUMENT: &str = "--toggle-search";
const TOGGLE_WIDGETS_ARGUMENT: &str = "--toggle-widgets";

pub fn run() {
    // The dock's taskbar guard is this executable started again: it must not
    // reach the single-instance check, which would hand it to the app.
    if dock::run_taskbar_guard_if_requested() {
        return;
    }
    // So is the administrator helper, and its one-off setup steps.
    if admin_helper::run_if_requested() {
        return;
    }
    autostart::wait_for_desktop_if_signing_in();
    let app = tauri::Builder::default()
        // Launching the app a second time opens its settings instead of a
        // duplicate process fighting over the same hotkey. `--toggle-search`
        // lets other tools (mouse buttons, Stream Deck, scripts) open the notch,
        // and `--toggle-widgets` shows or hides the desktop widgets.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|argument| argument == TOGGLE_SEARCH_ARGUMENT) {
                notch::toggle_from_hotkey(app);
            } else if args.iter().any(|argument| argument == TOGGLE_WIDGETS_ARGUMENT) {
                desktop::toggle(app);
            } else if args.iter().any(|argument| argument == autostart::AT_SIGN_IN_ARGUMENT) {
                log::info!("Started again at sign-in: already running");
            } else {
                settings_window::open(app);
            }
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                // The test copy also logs this app's own details (Quick Accent decisions...).
                .level_for(
                    "l8_tools_kits_lib",
                    if cfg!(debug_assertions) { log::LevelFilter::Debug } else { log::LevelFilter::Info },
                )
                .build(),
        )
        .plugin(hotkey::plugin())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![autostart::AT_SIGN_IN_ARGUMENT]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Alt+F4 while the notch has the focus would destroy it for good
            // (nothing recreates it): closing the notch only folds it.
            tauri::WindowEvent::CloseRequested { api, .. } if window.label() == notch::NOTCH_WINDOW_LABEL => {
                api.prevent_close();
                log::debug!("Close asked for the notch window: folding it instead");
                notch::collapse(window.app_handle(), true);
            }
            // Same for the dock, the status area and the desktop widgets: only their settings remove them.
            tauri::WindowEvent::CloseRequested { api, .. }
                if dock::is_dock_label(window.label())
                    || desktop::is_desktop_label(window.label())
                    || window.label() == dock::POPOVER_WINDOW_LABEL
                    || window.label() == status_area::WINDOW_LABEL =>
            {
                api.prevent_close();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::search,
            commands::frequent_items,
            commands::execute_result,
            commands::resolve_icon,
            commands::notch_state,
            commands::notch_collapse,
            commands::get_wallpaper,
            commands::media_state,
            commands::media_command,
            commands::media_open_source,
            commands::audio_bars_set_visible,
            commands::update_state,
            commands::update_check,
            commands::update_install,
            commands::quick_accent_preview,
            commands::timer_state,
            commands::timer_command,
            commands::notch_set_layout,
            commands::notch_set_notice,
            commands::notch_play_notice_sound,
            commands::open_updates_settings,
            commands::dock_state,
            commands::dock_activate,
            commands::dock_open_start,
            commands::start_all_apps,
            commands::start_open_recent,
            commands::start_image,
            commands::start_open_settings,
            commands::dock_ready,
            commands::dock_context_menu,
            commands::dock_show_previews,
            commands::dock_popover_ready,
            commands::dock_popover_layout,
            commands::dock_popover_close,
            commands::dock_popover_action,
            commands::dock_popover_jump,
            commands::dock_preview_window,
            commands::dock_start_menu,
            commands::dock_start_action,
            commands::dock_desktops,
            commands::dock_switch_desktop,
            commands::dock_set_order,
            commands::dock_group_apps,
            commands::dock_open_group,
            commands::dock_open_stack_group,
            commands::dock_set_stack_order,
            commands::dock_group_stacks,
            commands::dock_stack_entries,
            commands::dock_stack_action,
            commands::dock_suspend_group,
            commands::dock_resume_group,
            commands::dock_item_menu,
            commands::dock_member_menu,
            commands::dock_member_menu_closed,
            commands::dock_show_label,
            commands::dock_hide_label,
            commands::dock_item_action,
            commands::dock_new_window,
            commands::dock_open_stack,
            commands::dock_stack_open,
            commands::dock_new_desktop,
            commands::dock_close_desktop,
            commands::dock_task_view,
            commands::dock_volume,
            commands::dock_hide_previews,
            commands::dock_set_width,
            commands::dock_set_icons,
            commands::status_area_state,
            commands::status_area_ready,
            commands::status_area_layout,
            commands::status_area_set_power_mode,
            commands::status_area_open_system_page,
            commands::status_area_set_volume,
            commands::status_area_set_mute,
            commands::status_area_set_default_device,
            commands::status_area_watch_mixer,
            commands::status_area_set_app_volume,
            commands::status_area_set_app_mute,
            commands::status_area_tray_click,
            commands::status_area_set_bluetooth,
            commands::status_area_set_night_light,
            commands::status_area_set_night_light_warmth,
            commands::status_area_set_airplane_mode,
            commands::status_area_set_do_not_disturb,
            commands::status_area_set_hotspot,
            commands::status_area_next_keyboard_layout,
            commands::status_area_project_screen,
            commands::status_area_set_items,
            commands::status_area_watch_networks,
            commands::status_area_connect_wifi,
            commands::status_area_disconnect_wifi,
            commands::status_area_set_wifi,
            commands::desktop_state,
            commands::desktop_ready,
            commands::desktop_settled,
            commands::desktop_hit_area,
            commands::desktop_save_layout,
            commands::desktop_set_editing,
            commands::desktop_send_back,
            commands::desktop_items,
            commands::desktop_open_item,
            commands::desktop_open_settings,
            commands::desktop_swell_notch,
            commands::desktop_vitals,
            commands::desktop_drives,
            commands::desktop_power,
            commands::lyrics_for,
            commands::lyrics_translate,
            commands::weather_forecast,
            commands::weather_search,
            commands::recents_list,
            commands::recents_copy,
            commands::recents_open,
            commands::recents_drag,
            commands::recents_remove,
            commands::recents_clear,
            commands::recents_pin,
            commands::displays_list,
            commands::displays_refresh,
            commands::displays_set,
            commands::displays_turn_off,
            commands::displays_retry,
            commands::displays_apply_preset,
            commands::displays_try_evening,
            commands::displays_evening_active,
            commands::settings_window_ready,
            commands::get_settings,
            commands::update_settings,
            commands::rebuild_index,
            commands::open_settings,
            commands::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("L8 Toolkit failed to start");

    app.run(|app, event| match event {
        // Closing the settings window must not quit a tray app; only an
        // explicit exit (tray menu, "Quit" command) carries an exit code.
        RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
        // The Windows taskbar comes back whenever the app stops.
        RunEvent::Exit => {
            admin_helper::shutdown(app);
            window_effects::shutdown(app);
            dock::shutdown(app);
            desktop::shutdown(app);
        }
        _ => {}
    });
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn Error>> {
    let config_dir = app.path().app_config_dir()?;
    let data_dir = app.path().app_data_dir()?;

    app.manage(SettingsStore::load(config_dir.join(SETTINGS_FILE_NAME)));
    app.manage(UsageStore::load(data_dir.join(USAGE_FILE_NAME)));
    app.manage(SearchService::new());
    app.manage(IconService::start());
    app.manage(NotchController::default());
    app.manage(HotkeyState::default());
    app.manage(FullscreenPause::default());
    app.manage(WallpaperCache::new(app.path().app_cache_dir()?));
    app.manage(MediaService::default());
    app.manage(weather::WeatherService::default());
    app.manage(lyrics::LyricsService::default());
    app.manage(AudioVisualizer::default());
    app.manage(UpdateService::default());
    app.manage(QuickAccentService::default());
    app.manage(TimerService::default());
    app.manage(RecentsService::load(data_dir.join(RECENTS_FOLDER_NAME)));
    app.manage(displays::DisplaysService::load(data_dir.join(DISPLAYS_FOLDER_NAME)));
    app.manage(brightness_bar::BrightnessBarService::default());

    tray::create(app)?;
    notch::initialize(app)?;
    dock::initialize(app, data_dir.clone());
    window_effects::initialize(app, data_dir.clone(), &app.state::<SettingsStore>().get());
    status_area::initialize(app);
    desktop::initialize(app, data_dir.clone());
    settings_sync::apply_on_startup(app);
    indexer::spawn_full_index(app);
    indexer::spawn_periodic_refresh(app);
    indexer::spawn_change_watchers(app);
    media::start_watcher(app);
    audio::start(app);
    updates::spawn_periodic_check(app);
    timer::start_watcher(app);
    recents::start(app);
    displays::start(app);
    brightness_bar::sync(app);
    admin_helper::initialize(app);
    log::info!("L8 Toolkit {} ready", app.package_info().version);
    Ok(())
}
