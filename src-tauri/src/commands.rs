//! IPC commands exposed to the web layer. Each one is a thin adapter; the
//! logic lives in the dedicated modules.

use tauri::{AppHandle, Manager, State};

use crate::actions::{self, ActionOutcome, ExecuteAction};
use crate::audio::{self, AudioVisualizer};
use crate::displays::{self, Control, DisplayView, DisplaysService};
use crate::quick_accent::{self, AccentLanguage, AccentPreviewRow};
use crate::recents::{self, RecentView, RecentsService};
use crate::icons::IconService;
use crate::i18n::{tr, Text};
use crate::indexer;
use crate::media::{MediaService, NowPlaying, PlaybackRequest};
use crate::platform::{self, ShellVerb};
use crate::backdrop::WallpaperCache;
use crate::notch::{self, NotchController, NotchSnapshot};
use crate::search::{SearchResult, SearchSection, SearchService};
use crate::settings::{AppSettings, SettingsStore};
use crate::settings_sync::{self, SettingsSnapshot};
use crate::settings_window;
use crate::timer::{self, TimerRequest, TimerService, TimerSnapshot};
use crate::updates::{self, UpdateService, UpdateState};
use crate::usage::UsageStore;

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
        .map_err(|error| format!("Icon task failed: {error}"))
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

/// The folded notch shows a second activity in a bubble beside it: the
/// pointer resting on that bubble opens the panel on it.
#[tauri::command]
pub fn notch_set_layout(controller: State<'_, NotchController>, bubble: bool) {
    controller.set_bubble(bubble);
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

