//! IPC commands exposed to the web layer. Each one is a thin adapter; the
//! logic lives in the dedicated modules.

use tauri::{AppHandle, Manager, State};

use crate::actions::{self, ActionOutcome, ExecuteAction};
use crate::audio::{self, AudioVisualizer};
use crate::backdrop::WallpaperCache;
use crate::desktop::{self, DesktopItem, DesktopSnapshot, DesktopWidget, Vitals};
use crate::displays::{self, Control, DisplayView, DisplaysService};
use crate::dock;
use crate::i18n::{tr, Text};
use crate::icons::IconService;
use crate::indexer;
use crate::lyrics::{self, Lyrics, TrackQuery};
use crate::media::{MediaService, NowPlaying, PlaybackRequest};
use crate::notch::{self, NotchController, NotchSnapshot};
use crate::platform::{self, DriveUsage, PowerStatus, ShellVerb};
use crate::quick_accent::{self, AccentLanguage, AccentPreviewRow};
use crate::recents::{self, RecentView, RecentsService};
use crate::search::{SearchResult, SearchSection, SearchService};
use crate::settings::{AppSettings, SettingsStore, WeatherPlace};
use crate::settings_sync::{self, SettingsSnapshot};
use crate::settings_window::{self, SettingsSection};
use crate::start_image::{self, StartImage};
use crate::status_area::{self, bluetooth, network, quick, sound, tray, DrawnRect, StatusAreaSnapshot, SystemPage};
use crate::timer::{self, TimerRequest, TimerService, TimerSnapshot};
use crate::updates::{self, UpdateService, UpdateState};
use crate::usage::UsageStore;
use crate::weather::{self, Forecast};

const FREQUENT_ITEMS_LIMIT: usize = 6;

#[tauri::command]
pub async fn search(
    query: String,
    search: State<'_, SearchService>,
    usage: State<'_, UsageStore>,
    settings: State<'_, SettingsStore>,
) -> Result<Vec<SearchSection>, String> {
    let engine = settings.read(|settings| settings.spotlight.web_search_engine);
    let language = settings.language();
    Ok(usage.with_lookup(|lookup| search.search(&query, lookup, engine, language)))
}

#[tauri::command]
pub async fn frequent_items(usage: State<'_, UsageStore>) -> Result<Vec<SearchResult>, String> {
    Ok(usage.frequent(FREQUENT_ITEMS_LIMIT))
}

#[tauri::command]
pub async fn execute_result(
    app: AppHandle,
    result: SearchResult,
    action: ExecuteAction,
) -> Result<ActionOutcome, String> {
    actions::execute(&app, &result, action)
}

#[tauri::command]
pub async fn resolve_icon(target: String, icons: State<'_, IconService>) -> Result<Option<String>, String> {
    let service = icons.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.resolve(&target))
        .await
        .map_err(|error| format!("Icon task failed: {error}"))?
}

#[tauri::command]
pub fn notch_state(controller: State<'_, NotchController>) -> NotchSnapshot {
    controller.snapshot()
}

#[tauri::command]
pub fn notch_collapse(app: AppHandle, restore_focus: bool) {
    notch::collapse(&app, restore_focus);
}

/// Desktop wallpaper thumbnail for the Mica material.
#[tauri::command]
pub async fn get_wallpaper(cache: State<'_, WallpaperCache>) -> Result<Option<String>, String> {
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cache.data_url())
        .await
        .map_err(|error| format!("Wallpaper task failed: {error}"))?
}

#[tauri::command]
pub fn media_state(media: State<'_, MediaService>) -> Option<NowPlaying> {
    media.now_playing()
}

#[tauri::command]
pub async fn media_command(app: AppHandle, request: PlaybackRequest) -> Result<(), String> {
    let language = app.state::<SettingsStore>().language();
    tauri::async_runtime::spawn_blocking(move || app.state::<MediaService>().send(request, language))
        .await
        .map_err(|error| format!("Media task failed: {error}"))?
}

/// The notch shows (or stops showing) the audio bars. Ignored when the
/// settings turn them off.
#[tauri::command]
pub fn audio_bars_set_visible(app: AppHandle, visible: bool) {
    let wanted = visible && audio::bars_enabled(&app);
    app.state::<AudioVisualizer>().set_wanted(wanted);
}

/// Brings the player (Spotify, the browser...) to the front.
#[tauri::command]
pub async fn media_open_source(app: AppHandle) -> Result<(), String> {
    let target = app
        .state::<MediaService>()
        .now_playing()
        .and_then(|playing| playing.source_launch_target)
        .ok_or_else(|| tr(app.state::<SettingsStore>().language(), Text::ErrorPlayerUnknown).to_string())?;
    platform::shell_open(&target, ShellVerb::Open)?;
    notch::collapse(&app, false);
    Ok(())
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> SettingsSnapshot {
    settings_sync::snapshot(&app)
}

#[tauri::command]
pub async fn update_settings(app: AppHandle, settings: AppSettings) -> Result<SettingsSnapshot, String> {
    settings_sync::apply(&app, settings)
}

#[tauri::command]
pub async fn rebuild_index(app: AppHandle) -> Result<(), String> {
    indexer::spawn_full_index(&app);
    Ok(())
}

#[tauri::command]
pub async fn open_settings(app: AppHandle) -> Result<(), String> {
    notch::collapse(&app, false);
    settings_window::open(&app);
    Ok(())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub fn update_state(service: State<'_, UpdateService>) -> UpdateState {
    service.state()
}

/// Asks GitHub for a newer version (Settings › Updates › Check now).
#[tauri::command]
pub async fn update_check(app: AppHandle) -> UpdateState {
    updates::check(&app).await
}

/// Downloads, verifies and installs the newest version; the app restarts.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    updates::install(&app).await
}

/// The settings page has drawn its first content: the window can appear.
#[tauri::command]
pub fn settings_window_ready(app: AppHandle) {
    settings_window::reveal(&app, "page ready");
}

/// Letters and their accents for these languages (Settings › Quick Accent).
#[tauri::command]
pub fn quick_accent_preview(languages: Vec<AccentLanguage>) -> Vec<AccentPreviewRow> {
    quick_accent::preview(&languages)
}

#[tauri::command]
pub fn timer_state(timer: State<'_, TimerService>) -> TimerSnapshot {
    timer.snapshot()
}

/// Start, pause, resume, reset, add time or skip (Timer tab).
#[tauri::command]
pub fn timer_command(app: AppHandle, request: TimerRequest) -> TimerSnapshot {
    timer::apply(&app, request)
}

/// The folded notch's geometry: its width (each activity has its own) and
/// whether a second activity sits in a bubble beside it. Resting the pointer
/// on either opens the panel on what it shows.
#[tauri::command]
pub fn notch_set_layout(controller: State<'_, NotchController>, bubble: bool, idle_width: f64) {
    controller.set_layout(bubble, idle_width);
}

/// The web layer shows (or removes) the update notice on the folded notch:
/// the window stays visible and takes clicks over it.
#[tauri::command]
pub fn notch_set_notice(app: AppHandle, active: bool) {
    notch::set_notice(&app, active);
}

/// The update notice just appeared: a short sound draws the eye to it.
#[tauri::command]
pub fn notch_play_notice_sound() {
    platform::play_notification_sound();
}

/// The update notice was clicked: Settings opens on its Updates section.
#[tauri::command]
pub fn open_updates_settings(app: AppHandle) {
    settings_window::open_section(&app, settings_window::SettingsSection::Updates);
}

/// What the dock shows when its page loads (then events keep it current).
#[tauri::command]
pub fn dock_state(app: AppHandle, window: tauri::WebviewWindow) -> dock::DockSnapshot {
    dock::snapshot(&app, window.label())
}

/// A click on an app in the dock.
#[tauri::command]
pub fn dock_activate(app: AppHandle, id: String) {
    dock::activate(&app, &id);
}

/// The dock's Start button: L8's Start panel, or Windows' own Start menu.
#[tauri::command]
pub async fn dock_open_start(app: AppHandle, window: tauri::WebviewWindow, anchor_x: f64) -> Result<(), String> {
    let label = window.label().to_string();
    // The panel reads the recent files: off the main thread.
    tauri::async_runtime::spawn_blocking(move || dock::open_start(&app, &label, anchor_x))
        .await
        .map_err(|error| format!("Start task failed: {error}"))
}

/// Every installed app, by name (the Start panel's second tab).
#[tauri::command]
pub fn start_all_apps(app: AppHandle) -> Vec<crate::search::SearchResult> {
    crate::start::all_apps(&app)
}

/// An app of the Start panel's recent row.
#[tauri::command]
pub fn start_open_recent(app: AppHandle, id: String) {
    dock::open_recent_app(&app, &id);
}

/// The picture of the Start panel's dashboard. The page names the file: one
/// just picked in the settings is shown before that choice is saved.
#[tauri::command]
pub async fn start_image(path: String) -> Result<StartImage, String> {
    tauri::async_runtime::spawn_blocking(move || start_image::read(std::path::Path::new(&path)))
        .await
        .map_err(|error| format!("Image task failed: {error}"))?
}

/// The Start panel asks for its own settings (no picture chosen yet).
#[tauri::command]
pub async fn start_open_settings(app: AppHandle) -> Result<(), String> {
    dock::close_popover(&app, false);
    settings_window::open_section(&app, SettingsSection::Dock);
    Ok(())
}

/// Right-click on an app of the dock (`id`), or beside the apps (None);
/// `anchor_x` is the icon's centre in the dock window (CSS px).
#[tauri::command]
pub async fn dock_context_menu(
    app: AppHandle,
    window: tauri::WebviewWindow,
    id: Option<String>,
    anchor_x: f64,
) -> Result<(), String> {
    let label = window.label().to_string();
    // Reading the app's jump list touches files and COM: off the main thread.
    tauri::async_runtime::spawn_blocking(move || dock::show_context_menu(&app, &label, id.as_deref(), anchor_x))
        .await
        .map_err(|error| format!("Menu task failed: {error}"))
}

/// The pointer rests on a running app of the dock: its window previews.
#[tauri::command]
pub fn dock_show_previews(app: AppHandle, window: tauri::WebviewWindow, id: String, anchor_x: f64) {
    dock::show_previews(&app, window.label(), &id, anchor_x);
}

/// Puts the window previews away (a menu stays open).
#[tauri::command]
pub fn dock_hide_previews(app: AppHandle) {
    dock::hide_previews(&app);
}

/// The popover's page has loaded.
#[tauri::command]
pub fn dock_popover_ready(app: AppHandle) {
    dock::popover_ready(&app);
}

/// The popover's page laid its content out (CSS px of its window).
#[tauri::command]
pub fn dock_popover_layout(
    app: AppHandle,
    generation: u64,
    width: f64,
    height: f64,
    slots: Vec<dock::PreviewSlot>,
    float_width: Option<f64>,
) {
    dock::popover_layout(&app, generation, width, height, slots, float_width);
}

/// Escape, a click elsewhere, or the popover's work is done.
#[tauri::command]
pub fn dock_popover_close(app: AppHandle, restore_focus: bool) {
    dock::close_popover(&app, restore_focus);
}

#[tauri::command]
pub fn dock_popover_action(app: AppHandle, action: dock::MenuAction) {
    dock::menu_action(&app, action);
}

/// A jump list item, by its category and position in the menu.
#[tauri::command]
pub fn dock_popover_jump(app: AppHandle, category: usize, item: usize) {
    dock::launch_jump_item(&app, category, item);
}

/// A window preview was clicked (bring it forward) or closed.
#[tauri::command]
pub fn dock_preview_window(app: AppHandle, handle: isize, close: bool) {
    dock::preview_window_action(&app, handle, close);
}

/// Right-click on the dock's Start button: the Win+X links above it.
#[tauri::command]
pub fn dock_start_menu(app: AppHandle, window: tauri::WebviewWindow, anchor_x: f64) {
    dock::show_start_menu(&app, window.label(), anchor_x);
}

#[tauri::command]
pub fn dock_start_action(app: AppHandle, action: dock::StartAction) {
    dock::run_start_action(&app, action);
}

/// The dock's desktops button.
#[tauri::command]
pub fn dock_desktops(app: AppHandle, window: tauri::WebviewWindow, anchor_x: f64) {
    dock::show_desktops(&app, window.label(), anchor_x);
}

#[tauri::command]
pub fn dock_switch_desktop(app: AppHandle, index: usize) {
    dock::switch_desktop(&app, index);
}

#[tauri::command]
pub fn dock_close_desktop(app: AppHandle, index: usize) {
    dock::close_desktop(&app, index);
}

/// Middle click on an app of the dock: a new window of it.
#[tauri::command]
pub fn dock_new_window(app: AppHandle, id: String) {
    dock::new_window(&app, &id);
}

/// A group's icon was clicked: a small dock of its apps stands on the dock.
#[tauri::command]
pub fn dock_open_group(app: AppHandle, window: tauri::WebviewWindow, group: String, anchor_x: f64) {
    dock::show_group(&app, window.label(), &group, anchor_x);
}

/// A group of stacks' icon was clicked: a small dock of its folders.
#[tauri::command]
pub fn dock_open_stack_group(app: AppHandle, window: tauri::WebviewWindow, group: String, anchor_x: f64) {
    dock::show_stack_group(&app, window.label(), &group, anchor_x);
}

/// The stacks were put in a new order by dragging one.
#[tauri::command]
pub fn dock_set_stack_order(app: AppHandle, keys: Vec<String>) {
    dock::set_stack_order(&app, &keys);
}

/// A stack was dropped on another one, or on a group of stacks.
#[tauri::command]
pub fn dock_group_stacks(app: AppHandle, source: String, target: String) {
    dock::group_stacks(&app, &source, &target);
}

/// The latest files of one of the dock's stacks (a folder of a group's small dock).
#[tauri::command]
pub async fn dock_stack_entries(app: AppHandle, path: String) -> Result<Vec<dock::StackEntry>, String> {
    // The folder is read from disk: off the main thread.
    tauri::async_runtime::spawn_blocking(move || dock::stack_entries(&app, &path))
        .await
        .map_err(|error| format!("Stack task failed: {error}"))
}

/// An entry of the right-click menu of a folder in a group of stacks.
#[tauri::command]
pub fn dock_stack_action(app: AppHandle, path: String, action: dock::StackAction) {
    dock::stack_action(&app, &path, action);
}

/// The volume bar needs the room: a group's small dock steps aside.
#[tauri::command]
pub fn dock_suspend_group(app: AppHandle) {
    dock::suspend_group(&app);
}

/// The volume bar is gone: the group's small dock comes back.
#[tauri::command]
pub fn dock_resume_group(app: AppHandle) {
    dock::resume_group(&app);
}

/// An app of a group's small dock was right-clicked: its own menu opens.
#[tauri::command]
pub async fn dock_member_menu(app: AppHandle, id: String) -> Result<(), String> {
    // The app's jump list is read from disk: off the main thread.
    tauri::async_runtime::spawn_blocking(move || dock::show_member_menu(&app, &id))
        .await
        .map_err(|error| format!("Menu task failed: {error}"))
}

/// The menu inside a group's small dock was put away (Escape, a click beside it).
#[tauri::command]
pub fn dock_member_menu_closed(app: AppHandle) {
    dock::hide_member_menu(&app);
}

/// The pointer rests on an icon with no previews: its name floats above it.
#[tauri::command]
pub fn dock_show_label(app: AppHandle, window: tauri::WebviewWindow, text: String, anchor_x: f64) {
    dock::show_label(&app, window.label(), text, anchor_x);
}

/// The pointer left that icon.
#[tauri::command]
pub fn dock_hide_label(app: AppHandle) {
    dock::hide_label(&app);
}

/// Right-click on a stack or a group (`kind`: "stack" or "group"; `id`: its
/// folder or its id).
#[tauri::command]
pub fn dock_item_menu(app: AppHandle, window: tauri::WebviewWindow, kind: String, id: String, anchor_x: f64) {
    dock::show_item_menu(&app, window.label(), &kind, &id, anchor_x);
}

/// An entry of such a menu.
#[tauri::command]
pub fn dock_item_action(app: AppHandle, action: dock::ItemAction) {
    dock::item_action(&app, action);
}

/// A stack of the dock (`index` in its settings) was clicked.
#[tauri::command]
pub async fn dock_open_stack(
    app: AppHandle,
    window: tauri::WebviewWindow,
    index: usize,
    anchor_x: f64,
) -> Result<(), String> {
    let label = window.label().to_string();
    // The folder is read from disk: off the main thread.
    tauri::async_runtime::spawn_blocking(move || dock::show_stack(&app, &label, index, anchor_x))
        .await
        .map_err(|error| format!("Stack task failed: {error}"))
}

/// A file or folder picked in a stack's fan.
#[tauri::command]
pub fn dock_stack_open(app: AppHandle, path: String) {
    dock::open_stack_item(&app, &path);
}

/// The dock's row was put in a new order by dragging an icon.
#[tauri::command]
pub fn dock_set_order(app: AppHandle, keys: Vec<String>, pinned_count: usize) {
    dock::set_order(&app, &keys, pinned_count);
}

/// An icon was dropped on another one, or on a group.
#[tauri::command]
pub fn dock_group_apps(app: AppHandle, source: String, target: String) {
    dock::group_apps(&app, &source, &target);
}

#[tauri::command]
pub fn dock_new_desktop(app: AppHandle) {
    dock::new_desktop(&app);
}

#[tauri::command]
pub fn dock_task_view(app: AppHandle) {
    dock::open_task_view(&app);
}

/// The mouse wheel over the dock: `steps` volume steps, up when positive
/// (0 reads it). None when the setting is off.
#[tauri::command]
pub async fn dock_volume(app: AppHandle, steps: i32) -> Result<Option<crate::platform::VolumeState>, String> {
    tauri::async_runtime::spawn_blocking(move || dock::change_volume(&app, steps))
        .await
        .map_err(|error| format!("Volume task failed: {error}"))?
}

/// The dock's page has drawn itself: its window can be shown.
#[tauri::command]
pub fn dock_ready(app: AppHandle, window: tauri::WebviewWindow) {
    dock::page_ready(&app, window.label());
}

/// The width the dock's content needs, in CSS pixels.
#[tauri::command]
pub fn dock_set_width(app: AppHandle, window: tauri::WebviewWindow, width: f64) {
    dock::set_width(&app, window.label(), width);
}

/// Where the apps' icons are in the dock, in CSS pixels.
#[tauri::command]
pub fn dock_set_icons(app: AppHandle, window: tauri::WebviewWindow, icons: Vec<dock::DockIcon>) {
    dock::set_icons(&app, window.label(), icons);
}

/// What the status area shows when its page loads (then events keep it current).
#[tauri::command]
pub async fn status_area_state(app: AppHandle) -> Result<StatusAreaSnapshot, String> {
    // The quick settings are read through blocking system calls.
    off_main_thread(move || Ok(status_area::snapshot(&app))).await
}

/// The status area's page has drawn itself: its window can be shown.
#[tauri::command]
pub fn status_area_ready(app: AppHandle) {
    status_area::page_ready(&app);
}

/// What the status area draws (CSS px rectangles), whether its panel is open
/// and whether the pill is on screen (folded away, the rects say where it would be).
#[tauri::command]
pub fn status_area_layout(app: AppHandle, rects: Vec<DrawnRect>, panel_open: bool, present: bool) {
    status_area::set_layout(&app, rects, panel_open, present);
}

#[tauri::command]
pub fn status_area_set_power_mode(app: AppHandle, mode: platform::PowerMode) -> Result<(), String> {
    status_area::set_power_mode(&app, mode)
}

/// A link from a panel to the matching page of Windows' Settings.
#[tauri::command]
pub fn status_area_open_system_page(page: SystemPage) -> Result<(), String> {
    status_area::open_system_page(page)
}

/// Sound calls go through COM: off the main thread, which draws the windows.
async fn off_main_thread<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())?
}

/// The default output's (or microphone's) level, 0 to 1.
#[tauri::command]
pub async fn status_area_set_volume(flow: platform::AudioFlow, volume: f32) -> Result<(), String> {
    off_main_thread(move || sound::set_volume(flow, volume)).await
}

#[tauri::command]
pub async fn status_area_set_mute(flow: platform::AudioFlow, muted: bool) -> Result<(), String> {
    off_main_thread(move || sound::set_mute(flow, muted)).await
}

/// Makes a device the default one for its direction.
#[tauri::command]
pub async fn status_area_set_default_device(id: String) -> Result<(), String> {
    off_main_thread(move || sound::set_default_device(&id)).await
}

/// The sound panel opened (true) or closed: returns the mixer's apps while it is open.
#[tauri::command]
pub async fn status_area_watch_mixer(app: AppHandle, watched: bool) -> Result<Vec<platform::AppAudio>, String> {
    off_main_thread(move || Ok(sound::watch_mixer(&app, watched))).await
}

#[tauri::command]
pub async fn status_area_set_app_volume(app: AppHandle, id: String, volume: f32) -> Result<(), String> {
    off_main_thread(move || sound::set_app_volume(&app, &id, volume)).await
}

/// The network panel opened (true) or closed: returns the networks in range while it is open.
#[tauri::command]
pub async fn status_area_watch_networks(
    app: AppHandle,
    watched: bool,
    adapter: Option<String>,
) -> Result<platform::WifiScan, String> {
    off_main_thread(move || Ok(network::watch_networks(&app, watched, adapter))).await
}

/// A click on a background app's icon, at a point of the status area (CSS px),
/// passed on to the app (it opens its window or its menu).
#[tauri::command]
pub fn status_area_tray_click(
    app: AppHandle,
    id: String,
    click: platform::TrayClick,
    x: f64,
    y: f64,
) -> Result<(), String> {
    tray::click(&app, &id, click, x, y)
}

/// The items of the pill, dragged into a new order.
#[tauri::command]
pub fn status_area_set_items(app: AppHandle, items: Vec<crate::settings::StatusItem>) {
    status_area::set_items(&app, &items);
}

/// Switches the Bluetooth radio.
#[tauri::command]
pub async fn status_area_set_bluetooth(on: bool) -> Result<(), String> {
    off_main_thread(move || bluetooth::set(on)).await
}

/// Switches night light.
#[tauri::command]
pub async fn status_area_set_night_light(app: AppHandle, on: bool) -> Result<(), String> {
    off_main_thread(move || quick::set_night_light(&app, on)).await
}

/// How warm L8's night light is, 10 to 100.
#[tauri::command]
pub async fn status_area_set_night_light_warmth(app: AppHandle, warmth: u8) -> Result<(), String> {
    off_main_thread(move || quick::set_night_light_warmth(&app, warmth)).await
}

/// Switches airplane mode (Windows' system-wide radio state).
#[tauri::command]
pub async fn status_area_set_airplane_mode(app: AppHandle, on: bool) -> Result<(), String> {
    off_main_thread(move || quick::set_airplane_mode(&app, on)).await
}

/// Switches do not disturb.
#[tauri::command]
pub async fn status_area_set_do_not_disturb(app: AppHandle, on: bool) -> Result<(), String> {
    off_main_thread(move || quick::set_do_not_disturb(&app, on)).await
}

/// Switches the mobile hotspot.
#[tauri::command]
pub async fn status_area_set_hotspot(app: AppHandle, on: bool) -> Result<(), String> {
    off_main_thread(move || quick::set_hotspot(&app, on)).await
}

/// Moves the focused window to the next keyboard layout.
#[tauri::command]
pub async fn status_area_next_keyboard_layout(app: AppHandle) -> Result<(), String> {
    off_main_thread(move || quick::next_keyboard_layout(&app)).await
}

/// Picks a Win+P screen mode.
#[tauri::command]
pub async fn status_area_project_screen(mode: platform::ProjectionMode) -> Result<(), String> {
    off_main_thread(move || quick::project_screen(mode)).await
}

/// Joins a Wi-Fi network Windows already knows.
#[tauri::command]
pub async fn status_area_connect_wifi(app: AppHandle, adapter: Option<String>, ssid: String) -> Result<(), String> {
    off_main_thread(move || network::connect(&app, adapter.as_deref(), &ssid)).await
}

#[tauri::command]
pub async fn status_area_disconnect_wifi(app: AppHandle, adapter: Option<String>) -> Result<(), String> {
    off_main_thread(move || network::disconnect(&app, adapter.as_deref())).await
}

#[tauri::command]
pub async fn status_area_set_wifi(app: AppHandle, adapter: Option<String>, on: bool) -> Result<(), String> {
    off_main_thread(move || network::set_wifi(&app, adapter.as_deref(), on)).await
}

#[tauri::command]
pub async fn status_area_set_app_mute(app: AppHandle, id: String, muted: bool) -> Result<(), String> {
    off_main_thread(move || sound::set_app_mute(&app, &id, muted)).await
}

#[tauri::command]
pub fn recents_list(recents: State<'_, RecentsService>) -> Vec<RecentView> {
    recents.views()
}

/// Puts an item back on the clipboard.
#[tauri::command]
pub async fn recents_copy(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || recents::copy(&app, &id))
        .await
        .map_err(|error| format!("Copy task failed: {error}"))?
}

#[tauri::command]
pub fn recents_open(app: AppHandle, id: String) -> Result<(), String> {
    recents::open(&app, &id)
}

/// Drags an item into another app (called while the mouse button is held).
#[tauri::command]
pub fn recents_drag(app: AppHandle, id: String) -> Result<(), String> {
    recents::drag(&app, &id)
}

#[tauri::command]
pub fn recents_remove(app: AppHandle, id: String) {
    recents::remove(&app, &id);
}

/// The screens as last read (the Displays tab asks for a refresh too).
#[tauri::command]
pub fn displays_list(displays: State<'_, DisplaysService>) -> Vec<DisplayView> {
    displays.views()
}

/// Lists the screens again and reads their settings in the background;
/// `displays:changed` brings the result.
#[tauri::command]
pub fn displays_refresh(app: AppHandle) {
    if displays::enabled(&app) {
        displays::refresh(&app);
    }
}

/// A new value for one setting: a percentage for levels, 0/1 for mute, the
/// MCCS value for the input source.
#[tauri::command]
pub fn displays_set(app: AppHandle, id: String, control: Control, value: u32) {
    displays::set(&app, &id, control, value);
}

#[tauri::command]
pub fn displays_turn_off() {
    displays::turn_off();
}

/// Applies a display preset (in the background: the screens may have to be
/// listed first).
#[tauri::command]
pub fn displays_apply_preset(app: AppHandle, id: String) {
    std::thread::spawn(move || displays::apply_preset(&app, &id));
}

/// Evening mode on now ("Try it") or back to the saved settings.
#[tauri::command]
pub fn displays_try_evening(app: AppHandle, on: bool) {
    std::thread::spawn(move || {
        if on {
            let evening = app.state::<SettingsStore>().read(|settings| settings.displays.evening.screens.clone());
            displays::start_evening(&app, &evening);
        } else {
            displays::end_evening(&app);
        }
    });
}

/// True while the screens wear their evening settings.
#[tauri::command]
pub fn displays_evening_active(app: AppHandle) -> bool {
    displays::evening_active(&app)
}

/// Probes again a monitor set aside after a crash.
#[tauri::command]
pub fn displays_retry(app: AppHandle, id: String) {
    displays::retry(&app, &id);
}

/// Pins an item at the head of Recents, or unpins it.
#[tauri::command]
pub fn recents_pin(app: AppHandle, id: String, pinned: bool) {
    recents::set_pinned(&app, &id, pinned);
}

#[tauri::command]
pub fn recents_clear(app: AppHandle) {
    recents::clear(&app);
}

#[tauri::command]
pub fn desktop_state(app: AppHandle, window: tauri::WebviewWindow) -> DesktopSnapshot {
    desktop::snapshot(&app, window.label())
}

/// The widgets' page drew itself: its window can be shown.
#[tauri::command]
pub async fn desktop_ready(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    desktop::page_ready(&app, window.label());
    Ok(())
}

/// The widgets finished leaving the screen.
#[tauri::command]
pub async fn desktop_settled(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    desktop::settled(&app, window.label());
    Ok(())
}

#[tauri::command]
pub fn desktop_hit_area(app: AppHandle, window: tauri::WebviewWindow, rects: Vec<DrawnRect>, dismissable: bool) {
    desktop::set_hit_area(&app, window.label(), rects, dismissable);
}

#[tauri::command]
pub async fn desktop_save_layout(
    app: AppHandle,
    window: tauri::WebviewWindow,
    widgets: Vec<DesktopWidget>,
) -> Result<(), String> {
    desktop::save_layout(&app, window.label(), widgets)
}

#[tauri::command]
pub async fn desktop_set_editing(app: AppHandle, editing: bool) -> Result<(), String> {
    desktop::set_editing(&app, editing);
    Ok(())
}

#[tauri::command]
pub async fn desktop_send_back(app: AppHandle) -> Result<(), String> {
    desktop::send_back(&app);
    Ok(())
}

/// What lies on the user's Desktop (reads folders).
#[tauri::command]
pub async fn desktop_items(app: AppHandle) -> Result<Vec<DesktopItem>, String> {
    tauri::async_runtime::spawn_blocking(move || desktop::desktop_items(&app))
        .await
        .map_err(|error| format!("Desktop task failed: {error}"))
}

/// Starts an app or opens a file of a desktop group.
#[tauri::command]
pub async fn desktop_open_item(app: AppHandle, target: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || desktop::open_item(&app, &target))
        .await
        .map_err(|error| format!("Open task failed: {error}"))?
}

#[tauri::command]
pub async fn desktop_open_settings(app: AppHandle) -> Result<(), String> {
    desktop::send_back(&app);
    settings_window::open_section(&app, SettingsSection::Desktop);
    Ok(())
}

#[tauri::command]
pub fn desktop_swell_notch(app: AppHandle, swollen: bool) {
    desktop::swell_notch(&app, swollen);
}

/// How busy the PC is (the first reading takes a moment).
#[tauri::command]
pub async fn desktop_vitals(app: AppHandle) -> Result<Vitals, String> {
    tauri::async_runtime::spawn_blocking(move || desktop::vitals(&app))
        .await
        .map_err(|error| format!("Vitals task failed: {error}"))
}

/// How full the drives are (a sleeping one takes a while to answer).
#[tauri::command]
pub async fn desktop_drives() -> Result<Vec<DriveUsage>, String> {
    tauri::async_runtime::spawn_blocking(platform::drives).await.map_err(|error| format!("Drives task failed: {error}"))
}

#[tauri::command]
pub fn desktop_power() -> Option<PowerStatus> {
    platform::power_status()
}

/// The lyrics of a song, or None when nobody wrote them down.
#[tauri::command]
pub async fn lyrics_for(app: AppHandle, track: TrackQuery) -> Result<Option<Lyrics>, String> {
    lyrics::find(&app, track).await
}

/// The same lines in another language, or None when they are in it already.
#[tauri::command]
pub async fn lyrics_translate(
    app: AppHandle,
    lines: Vec<String>,
    language: String,
) -> Result<Option<Vec<String>>, String> {
    lyrics::translate(&app, lines, &language).await
}

/// The weather of the city in the settings, or None until one is chosen.
#[tauri::command]
pub async fn weather_forecast(app: AppHandle) -> Result<Option<Forecast>, String> {
    weather::forecast(&app).await
}

/// Cities of that name, described in `language` ("fr").
#[tauri::command]
pub async fn weather_search(query: String, language: String) -> Result<Vec<WeatherPlace>, String> {
    let language = language.get(..2).filter(|code| code.bytes().all(|byte| byte.is_ascii_lowercase())).unwrap_or("en");
    weather::search_places(&query, language).await
}
