import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

import { createPreviewBackend } from "./preview-backend";
import type {
  AccentLanguage,
  AccentPreviewRow,
  ActionOutcome,
  AppAudio,
  AppSettings,
  AudioFlow,
  DesktopItem,
  DesktopSnapshot,
  DesktopWidget,
  DisplayControl,
  DisplayView,
  DockIcon,
  DockMenuAction,
  DockSnapshot,
  DrawnRect,
  DriveUsage,
  ExecuteAction,
  Forecast,
  ItemAction,
  Lyrics,
  NotchSnapshot,
  NowPlaying,
  PlaybackRequest,
  PowerMode,
  PowerStatus,
  PreviewSlot,
  RecentView,
  SearchResult,
  SearchSection,
  SettingsSnapshot,
  StackEntry,
  StartAction,
  StartImageFile,
  StatusAreaSnapshot,
  StatusItem,
  ProjectionMode,
  SystemPage,
  TimerRequest,
  TimerSnapshot,
  TrackQuery,
  TrayClick,
  UpdateState,
  Vitals,
  VolumeState,
  WeatherPlace,
  WifiScan,
} from "./types";

export const BACKEND_EVENTS = {
  notchOpened: "notch:opened",
  notchClosed: "notch:closed",
  settingsChanged: "settings:changed",
  indexStatus: "index:status",
  mediaChanged: "media:changed",
  /** Audio band levels (0-255, low to high frequencies), ~30 per second. */
  audioLevels: "media:levels",
  updateState: "update:state",
  accentState: "accent:state",
  timerState: "timer:state",
  /** A countdown or a Pomodoro phase ended. */
  timerFinished: "timer:finished",
  recentsChanged: "recents:changed",
  displaysChanged: "displays:changed",
  /** A screen capture was just added to Recents. */
  recentsScreenshot: "recents:screenshot",
  /** Files dragged over the notch: enter, leave or drop (FileDragEvent). */
  fileDrag: "notch:file-drag",
  /** Asks the settings window to show a section (the tray's "Install update"). */
  settingsNavigate: "settings:navigate",
  /** The dock's apps changed (DockApp[]). */
  dockApps: "dock:apps",
  /** The auto-hidden dock comes in (true) or goes away (false). */
  dockReveal: "dock:reveal",
  /** A volume key changed the volume (VolumeState): the volume bar shows. */
  dockKeyVolume: "dock:key-volume",
  /** The built-in screen's brightness changed ({ level } in percent): the notch shows it. */
  notchBrightness: "notch:brightness",
  /** The pointer came onto the dock (true) or left it (false). */
  dockHover: "dock:hover",
  /** Window previews stand on the dock (true) or are gone (false). */
  dockPreviews: "dock:previews",
  /** What the dock's popover shows: [generation, PopoverContent | null]. */
  dockPopoverContent: "dock-popover:content",
  /** The popover window is on screen (its generation). */
  dockPopoverShown: "dock-popover:shown",
  /** Where the previews' card stands in the window: [generation, CSS px from its left]. */
  dockPopoverShift: "dock-popover:shift",
  /** Folders are dragged over this dock (boolean): it makes room for a stack. */
  dockFolderDrag: "dock:folder-drag",
  /** The Start panel is closing (its generation): play the exit. */
  dockPopoverClosing: "dock-popover:closing",
  /** The menu of an app of the open group, shown inside its small dock (MemberMenu | null). */
  dockPopoverMemberMenu: "dock-popover:member-menu",
  /** The power state changed (PowerStatus | null). */
  statusPower: "status-area:power",
  /** The pointer came onto the status pill ([x, y] in CSS px) or left it (null). */
  statusHover: "status-area:hover",
  /** A press elsewhere: the status panel folds back. */
  statusDismiss: "status-area:dismiss",
  /** The sound devices or the default devices' levels changed (SoundSnapshot). */
  statusSound: "status-area:sound",
  /** The mixer's apps changed (AppAudio[]), only while the sound panel watches it. */
  statusApps: "status-area:apps",
  /** The connection changed (NetworkSnapshot). */
  statusNetwork: "status-area:network",
  /** The networks in range changed (WifiScan), only while the network panel lists them. */
  statusNetworks: "status-area:networks",
  /** The background apps' icons changed (TrayIconView[]). */
  statusTray: "status-area:tray",
  /** The Bluetooth radio or a paired device changed (BluetoothSnapshot). */
  statusBluetooth: "status-area:bluetooth",
  /** An optional quick setting changed (QuickSettings). */
  statusQuick: "status-area:quick",
  /** Where the desktop widgets should be now (DesktopStage). */
  desktopStage: "desktop:stage",
  /** A press beside the widgets: the open menu or group folds. */
  desktopDismiss: "desktop:dismiss",
  /** The pointer left the widgets: names shown on hover go away. */
  desktopPointerLeft: "desktop:pointer-left",
  /** The notch swells (true) while the desktop widgets come out of it or go back in. */
  notchSwell: "notch:swell",
} as const;

export type Unlisten = () => void;

/** Everything the UI needs from the Rust side, behind one typed surface. */
export interface Backend {
  search(query: string): Promise<SearchSection[]>;
  frequentItems(): Promise<SearchResult[]>;
  executeResult(result: SearchResult, action: ExecuteAction): Promise<ActionOutcome>;
  resolveIcon(target: string): Promise<string | null>;
  notchState(): Promise<NotchSnapshot>;
  notchCollapse(restoreFocus: boolean): Promise<void>;
  /** Desktop wallpaper thumbnail (Mica material), or null when unavailable. */
  getWallpaper(): Promise<string | null>;
  mediaState(): Promise<NowPlaying | null>;
  mediaCommand(request: PlaybackRequest): Promise<void>;
  /** Brings the player app to the front and closes the notch. */
  mediaOpenSource(): Promise<void>;
  /** Starts or stops the audio capture behind the notch's audio bars. */
  audioBarsSetVisible(visible: boolean): Promise<void>;
  updateState(): Promise<UpdateState>;
  /** Asks GitHub Releases for a newer version. */
  updateCheck(): Promise<UpdateState>;
  /** Downloads, verifies and installs the newest version; the app restarts. */
  updateInstall(): Promise<void>;
  /** Letters and their accents for these languages (empty: all). */
  quickAccentPreview(languages: AccentLanguage[]): Promise<AccentPreviewRow[]>;
  timerState(): Promise<TimerSnapshot>;
  timerCommand(request: TimerRequest): Promise<TimerSnapshot>;
  /** The folded notch's geometry, for Rust's hover zones (`idleWidth` in CSS pixels). */
  notchSetLayout(bubble: boolean, idleWidth: number): Promise<void>;
  /** A notice stays on the folded notch: its window stays visible and takes clicks over it. */
  notchSetNotice(active: boolean): Promise<void>;
  /** A short system sound, as the update notice appears. */
  notchPlayNoticeSound(): Promise<void>;
  /** Opens Settings on the Updates section. */
  openUpdatesSettings(): Promise<void>;
  dockState(): Promise<DockSnapshot>;
  /** Brings the app forward, or minimises it when it is in front. */
  dockActivate(id: string): Promise<void>;
  /** The Start button: L8's Start panel above it, or Windows' Start menu. */
  dockOpenStart(anchorX: number): Promise<void>;
  /** Every installed app, by name. */
  startAllApps(): Promise<SearchResult[]>;
  /** Brings an app of the Start panel's recent row forward, or starts it again. */
  startOpenRecent(id: string): Promise<void>;
  /** The picture of the Start panel, read from this file. */
  startImage(path: string): Promise<StartImageFile>;
  /** Opens Settings where the Start panel's picture is chosen. */
  startOpenSettings(): Promise<void>;
  /** The dock's page has drawn itself: Rust can show its window. */
  dockReady(): Promise<void>;
  /** Right-click on an app of the dock, or beside it (null); `anchorX`: the icon's centre (CSS px). */
  dockContextMenu(id: string | null, anchorX: number): Promise<void>;
  /** The pointer rests on a running app: its window previews above it. */
  dockShowPreviews(id: string, anchorX: number): Promise<void>;
  /** Puts the window previews away (a menu stays open). */
  dockHidePreviews(): Promise<void>;
  dockPopoverReady(): Promise<void>;
  /** The popover's laid-out size, and where its live previews go (CSS px). */
  /** `floatWidth`: what floats above a group's small dock (a menu, a fan), centred on it; the window widens for it. */
  dockPopoverLayout(generation: number, width: number, height: number, slots: PreviewSlot[], floatWidth?: number | null): Promise<void>;
  dockPopoverClose(restoreFocus: boolean): Promise<void>;
  dockPopoverAction(action: DockMenuAction): Promise<void>;
  /** A jump list item, by category and position. */
  dockPopoverJump(category: number, item: number): Promise<void>;
  /** A window picked in the previews: brought forward, or closed. */
  dockPreviewWindow(handle: number, close: boolean): Promise<void>;
  /** Right-click on the dock's Start button: the Win+X links above it. */
  dockStartMenu(anchorX: number): Promise<void>;
  dockStartAction(action: StartAction): Promise<void>;
  /** The desktops button: the list of virtual desktops above it. */
  dockDesktops(anchorX: number): Promise<void>;
  dockSwitchDesktop(index: number): Promise<void>;
  dockNewDesktop(): Promise<void>;
  /**
   * The dock's row was put in a new order: its items (an app's id, or
   * `group:<id>`), the first `pinnedCount` of them pinned.
   */
  dockSetOrder(keys: string[], pinnedCount: number): Promise<void>;
  /** An icon dropped on another one (or on a group): they become one group. */
  dockGroupApps(source: string, target: string): Promise<void>;
  /** A group's icon was clicked: a small dock of its apps stands on the dock. */
  dockOpenGroup(group: string, anchorX: number): Promise<void>;
  /** The volume bar needs the room: a group's small dock steps aside, and comes back. */
  dockSuspendGroup(): Promise<void>;
  dockResumeGroup(): Promise<void>;
  /** Right-click on a stack (by its folder) or a group (by id). */
  dockItemMenu(kind: "stack" | "group" | "stackgroup", id: string, anchorX: number): Promise<void>;
  /** A group of stacks' icon was clicked: a small dock of its folders. */
  dockOpenStackGroup(group: string, anchorX: number): Promise<void>;
  /** The stacks were put in a new order (`stack:<folder>` or `stackgroup:<id>` keys). */
  dockSetStackOrder(keys: string[]): Promise<void>;
  /** A stack dropped on another one, or on a group of stacks. */
  dockGroupStacks(source: string, target: string): Promise<void>;
  /** The latest files of one of the dock's stacks. */
  dockStackEntries(path: string): Promise<StackEntry[]>;
  /** An entry of the right-click menu of a folder in a group of stacks. */
  dockStackAction(path: string, action: "openFolder" | "removeFromGroup" | "removeStack"): Promise<void>;
  /** Right-click on an app of a group's small dock: its own menu, as when pinned alone. */
  dockMemberMenu(id: string): Promise<void>;
  /** That menu was put away; the group's small dock stays. */
  dockMemberMenuClosed(): Promise<void>;
  /** The pointer rests on an icon with no previews: its name floats above it. */
  dockShowLabel(text: string, anchorX: number): Promise<void>;
  dockHideLabel(): Promise<void>;
  dockItemAction(action: ItemAction): Promise<void>;
  /** Middle click on an app: a new window of it. */
  dockNewWindow(id: string): Promise<void>;
  /** A stack of the dock (its index in the settings) was clicked: its files open in a fan. */
  dockOpenStack(index: number, anchorX: number): Promise<void>;
  /** A file or folder picked in a stack's fan. */
  dockStackOpen(path: string): Promise<void>;
  /** Closes the desktop at this position (never the last one). */
  dockCloseDesktop(index: number): Promise<void>;
  /** Windows' Task View. */
  dockTaskView(): Promise<void>;
  /** The wheel over the dock: `steps` volume steps, up when positive; null when the setting is off. */
  dockVolume(steps: number): Promise<VolumeState | null>;
  /** The width of the dock's bar, in CSS pixels (Rust adds the room around it). */
  dockSetWidth(width: number): Promise<void>;
  /** Where the apps' icons are: minimised windows go there. */
  dockSetIcons(icons: DockIcon[]): Promise<void>;
  statusAreaState(): Promise<StatusAreaSnapshot>;
  /** The status area's page has drawn itself: Rust can show its window. */
  statusAreaReady(): Promise<void>;
  /**
   * What the status area draws (the pointer is "on" it only there), whether
   * its panel is open, and whether it is on screen at all (folded away, the
   * rects are where it would be: the top edge above them calls it back).
   */
  statusAreaLayout(rects: DrawnRect[], panelOpen: boolean, present: boolean): Promise<void>;
  statusAreaSetPowerMode(mode: PowerMode): Promise<void>;
  statusAreaOpenSystemPage(page: SystemPage): Promise<void>;
  /** The default output's (or microphone's) level, 0 to 1. */
  statusAreaSetVolume(flow: AudioFlow, volume: number): Promise<void>;
  statusAreaSetMute(flow: AudioFlow, muted: boolean): Promise<void>;
  statusAreaSetDefaultDevice(id: string): Promise<void>;
  /** The sound panel opened (true) or closed; resolves to the mixer's apps while open. */
  statusAreaWatchMixer(watched: boolean): Promise<AppAudio[]>;
  statusAreaSetAppVolume(id: string, volume: number): Promise<void>;
  statusAreaSetAppMute(id: string, muted: boolean): Promise<void>;
  statusAreaSetBluetooth(on: boolean): Promise<void>;
  statusAreaSetNightLight(on: boolean): Promise<void>;
  /** How warm L8's night light is, 10 to 100. */
  statusAreaSetNightLightWarmth(warmth: number): Promise<void>;
  statusAreaSetAirplaneMode(on: boolean): Promise<void>;
  statusAreaSetDoNotDisturb(on: boolean): Promise<void>;
  statusAreaSetHotspot(on: boolean): Promise<void>;
  /** The focused window takes the next keyboard layout. */
  statusAreaNextKeyboardLayout(): Promise<void>;
  statusAreaProjectScreen(mode: ProjectionMode): Promise<void>;
  /** The shown items in the order the user dragged them into on the pill. */
  statusAreaSetItems(items: StatusItem[]): Promise<void>;
  /** A click on a background app's icon, at a point of the status area (CSS px). */
  statusAreaTrayClick(id: string, click: TrayClick, x: number, y: number): Promise<void>;
  /** The network panel opened (true, a fresh scan starts) or closed; resolves to the networks in range. */
  statusAreaWatchNetworks(watched: boolean, adapter: string | null): Promise<WifiScan>;
  /** Joins a network Windows already knows. */
  statusAreaConnectWifi(adapter: string | null, ssid: string): Promise<void>;
  statusAreaDisconnectWifi(adapter: string | null): Promise<void>;
  statusAreaSetWifi(adapter: string | null, on: boolean): Promise<void>;
  desktopState(): Promise<DesktopSnapshot>;
  /** The widgets' page has drawn itself: Rust can show its window. */
  desktopReady(): Promise<void>;
  /** The widgets finished leaving: their window goes back down, or away. */
  desktopSettled(): Promise<void>;
  /**
   * Where the widgets are: at the desktop's level the pointer goes through
   * everywhere else. `dismissable`: a press elsewhere must fold a menu or a group.
   */
  desktopHitArea(rects: DrawnRect[], dismissable: boolean): Promise<void>;
  desktopSaveLayout(widgets: DesktopWidget[]): Promise<void>;
  /** Starts or ends the arranging of the widgets, always in front of the windows. */
  desktopSetEditing(editing: boolean): Promise<void>;
  /** Widgets brought in front go back where they came from. */
  desktopSendBack(): Promise<void>;
  /** What lies on the user's Desktop. */
  desktopItems(): Promise<DesktopItem[]>;
  /** Opens something one of the groups holds. */
  desktopOpenItem(target: string): Promise<void>;
  desktopOpenSettings(): Promise<void>;
  desktopSwellNotch(swollen: boolean): Promise<void>;
  /** How busy the PC is; a rate needs two readings, so the first one takes a moment. */
  desktopVitals(): Promise<Vitals>;
  desktopDrives(): Promise<DriveUsage[]>;
  desktopPower(): Promise<PowerStatus | null>;
  /** The lyrics of a track; null when nobody wrote them down. */
  lyricsFor(track: TrackQuery): Promise<Lyrics | null>;
  /** The same lines in another language; null when they are in it already. */
  lyricsTranslate(lines: string[], language: string): Promise<string[] | null>;
  /** The weather of the city in the settings; null until one is chosen. */
  weatherForecast(): Promise<Forecast | null>;
  /** Cities of that name, described in `language` ("fr"). */
  weatherSearch(query: string, language: string): Promise<WeatherPlace[]>;
  /** Files are dragged onto the idle notch: open it to receive them. */
  recentsList(): Promise<RecentView[]>;
  displaysList(): Promise<DisplayView[]>;
  /** Lists the screens again and reads their settings; `displays:changed` brings the result. */
  displaysRefresh(): Promise<void>;
  /** A percentage for levels, 0/1 for mute, the MCCS value for the input source. */
  displaysSet(id: string, control: DisplayControl, value: number): Promise<void>;
  displaysTurnOff(): Promise<void>;
  displaysRetry(id: string): Promise<void>;
  displaysApplyPreset(id: string): Promise<void>;
  /** Evening settings now ("Try it"), or back to the saved ones. */
  displaysTryEvening(on: boolean): Promise<void>;
  displaysEveningActive(): Promise<boolean>;
  /** Puts an item back on the clipboard (and moves it to the top). */
  recentsCopy(id: string): Promise<void>;
  recentsOpen(id: string): Promise<void>;
  /** Starts dragging an item into another app; call while the button is held. */
  recentsDrag(id: string): Promise<void>;
  recentsRemove(id: string): Promise<void>;
  recentsClear(): Promise<void>;
  recentsPin(id: string, pinned: boolean): Promise<void>;
  /** Files dropped on the notch (the shelf). */
  /** Files dragged over this window. */
  getSettings(): Promise<SettingsSnapshot>;
  updateSettings(settings: AppSettings): Promise<SettingsSnapshot>;
  rebuildIndex(): Promise<void>;
  openSettings(): Promise<void>;
  /** The settings page is drawn: Rust shows its (hidden) window. */
  settingsWindowReady(): Promise<void>;
  quitApp(): Promise<void>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<Unlisten>;
}

/** True inside the Tauri webview, false in a plain browser (design preview). */
export const isTauriRuntime = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const tauriBackend: Backend = {
  search: (query) => invoke("search", { query }),
  frequentItems: () => invoke("frequent_items"),
  executeResult: (result, action) => invoke("execute_result", { result, action }),
  resolveIcon: (target) => invoke("resolve_icon", { target }),
  notchState: () => invoke("notch_state"),
  notchCollapse: (restoreFocus) => invoke("notch_collapse", { restoreFocus }),
  getWallpaper: () => invoke("get_wallpaper"),
  mediaState: () => invoke("media_state"),
  mediaCommand: (request) => invoke("media_command", { request }),
  mediaOpenSource: () => invoke("media_open_source"),
  audioBarsSetVisible: (visible) => invoke("audio_bars_set_visible", { visible }),
  updateState: () => invoke("update_state"),
  updateCheck: () => invoke("update_check"),
  updateInstall: () => invoke("update_install"),
  quickAccentPreview: (languages) => invoke("quick_accent_preview", { languages }),
  timerState: () => invoke("timer_state"),
  timerCommand: (request) => invoke("timer_command", { request }),
  notchSetLayout: (bubble, idleWidth) => invoke("notch_set_layout", { bubble, idleWidth }),
  notchSetNotice: (active) => invoke("notch_set_notice", { active }),
  notchPlayNoticeSound: () => invoke("notch_play_notice_sound"),
  openUpdatesSettings: () => invoke("open_updates_settings"),
  dockState: () => invoke("dock_state"),
  dockActivate: (id) => invoke("dock_activate", { id }),
  dockOpenStart: (anchorX) => invoke("dock_open_start", { anchorX }),
  startOpenRecent: (id) => invoke("start_open_recent", { id }),
  startImage: (path) => invoke("start_image", { path }),
  startOpenSettings: () => invoke("start_open_settings"),
  startAllApps: () => invoke("start_all_apps"),
  dockReady: () => invoke("dock_ready"),
  dockContextMenu: (id, anchorX) => invoke("dock_context_menu", { id, anchorX }),
  dockShowPreviews: (id, anchorX) => invoke("dock_show_previews", { id, anchorX }),
  dockHidePreviews: () => invoke("dock_hide_previews"),
  dockPopoverReady: () => invoke("dock_popover_ready"),
  dockPopoverLayout: (generation, width, height, slots, floatWidth = null) =>
    invoke("dock_popover_layout", { generation, width, height, slots, floatWidth }),
  dockPopoverClose: (restoreFocus) => invoke("dock_popover_close", { restoreFocus }),
  dockPopoverAction: (action) => invoke("dock_popover_action", { action }),
  dockPopoverJump: (category, item) => invoke("dock_popover_jump", { category, item }),
  dockPreviewWindow: (handle, close) => invoke("dock_preview_window", { handle, close }),
  dockStartMenu: (anchorX) => invoke("dock_start_menu", { anchorX }),
  dockStartAction: (action) => invoke("dock_start_action", { action }),
  dockDesktops: (anchorX) => invoke("dock_desktops", { anchorX }),
  dockSwitchDesktop: (index) => invoke("dock_switch_desktop", { index }),
  dockNewDesktop: () => invoke("dock_new_desktop"),
  dockSetOrder: (keys, pinnedCount) => invoke("dock_set_order", { keys, pinnedCount }),
  dockGroupApps: (source, target) => invoke("dock_group_apps", { source, target }),
  dockOpenGroup: (group, anchorX) => invoke("dock_open_group", { group, anchorX }),
  dockSuspendGroup: () => invoke("dock_suspend_group"),
  dockResumeGroup: () => invoke("dock_resume_group"),
  dockItemMenu: (kind, id, anchorX) => invoke("dock_item_menu", { kind, id, anchorX }),
  dockOpenStackGroup: (group, anchorX) => invoke("dock_open_stack_group", { group, anchorX }),
  dockSetStackOrder: (keys) => invoke("dock_set_stack_order", { keys }),
  dockGroupStacks: (source, target) => invoke("dock_group_stacks", { source, target }),
  dockStackEntries: (path) => invoke("dock_stack_entries", { path }),
  dockStackAction: (path, action) => invoke("dock_stack_action", { path, action }),
  dockMemberMenu: (id) => invoke("dock_member_menu", { id }),
  dockMemberMenuClosed: () => invoke("dock_member_menu_closed"),
  dockShowLabel: (text, anchorX) => invoke("dock_show_label", { text, anchorX }),
  dockHideLabel: () => invoke("dock_hide_label"),
  dockItemAction: (action) => invoke("dock_item_action", { action }),
  dockNewWindow: (id) => invoke("dock_new_window", { id }),
  dockOpenStack: (index, anchorX) => invoke("dock_open_stack", { index, anchorX }),
  dockStackOpen: (path) => invoke("dock_stack_open", { path }),
  dockCloseDesktop: (index) => invoke("dock_close_desktop", { index }),
  dockTaskView: () => invoke("dock_task_view"),
  dockVolume: (steps) => invoke("dock_volume", { steps }),
  dockSetWidth: (width) => invoke("dock_set_width", { width }),
  dockSetIcons: (icons) => invoke("dock_set_icons", { icons }),
  statusAreaState: () => invoke("status_area_state"),
  statusAreaReady: () => invoke("status_area_ready"),
  statusAreaLayout: (rects, panelOpen, present) => invoke("status_area_layout", { rects, panelOpen, present }),
  statusAreaSetPowerMode: (mode) => invoke("status_area_set_power_mode", { mode }),
  statusAreaOpenSystemPage: (page) => invoke("status_area_open_system_page", { page }),
  statusAreaSetVolume: (flow, volume) => invoke("status_area_set_volume", { flow, volume }),
  statusAreaSetMute: (flow, muted) => invoke("status_area_set_mute", { flow, muted }),
  statusAreaSetDefaultDevice: (id) => invoke("status_area_set_default_device", { id }),
  statusAreaWatchMixer: (watched) => invoke("status_area_watch_mixer", { watched }),
  statusAreaSetAppVolume: (id, volume) => invoke("status_area_set_app_volume", { id, volume }),
  statusAreaSetAppMute: (id, muted) => invoke("status_area_set_app_mute", { id, muted }),
  statusAreaSetBluetooth: (on) => invoke("status_area_set_bluetooth", { on }),
  statusAreaSetNightLight: (on) => invoke("status_area_set_night_light", { on }),
  statusAreaSetNightLightWarmth: (warmth) => invoke("status_area_set_night_light_warmth", { warmth }),
  statusAreaSetAirplaneMode: (on) => invoke("status_area_set_airplane_mode", { on }),
  statusAreaSetDoNotDisturb: (on) => invoke("status_area_set_do_not_disturb", { on }),
  statusAreaSetHotspot: (on) => invoke("status_area_set_hotspot", { on }),
  statusAreaNextKeyboardLayout: () => invoke("status_area_next_keyboard_layout"),
  statusAreaProjectScreen: (mode) => invoke("status_area_project_screen", { mode }),
  statusAreaSetItems: (items) => invoke("status_area_set_items", { items }),
  statusAreaTrayClick: (id, click, x, y) => invoke("status_area_tray_click", { id, click, x, y }),
  statusAreaWatchNetworks: (watched, adapter) => invoke("status_area_watch_networks", { watched, adapter }),
  statusAreaConnectWifi: (adapter, ssid) => invoke("status_area_connect_wifi", { adapter, ssid }),
  statusAreaDisconnectWifi: (adapter) => invoke("status_area_disconnect_wifi", { adapter }),
  statusAreaSetWifi: (adapter, on) => invoke("status_area_set_wifi", { adapter, on }),
  desktopState: () => invoke("desktop_state"),
  desktopReady: () => invoke("desktop_ready"),
  desktopSettled: () => invoke("desktop_settled"),
  desktopHitArea: (rects, dismissable) => invoke("desktop_hit_area", { rects, dismissable }),
  desktopSaveLayout: (widgets) => invoke("desktop_save_layout", { widgets }),
  desktopSetEditing: (editing) => invoke("desktop_set_editing", { editing }),
  desktopSendBack: () => invoke("desktop_send_back"),
  desktopItems: () => invoke("desktop_items"),
  desktopOpenItem: (target) => invoke("desktop_open_item", { target }),
  desktopOpenSettings: () => invoke("desktop_open_settings"),
  desktopSwellNotch: (swollen) => invoke("desktop_swell_notch", { swollen }),
  desktopVitals: () => invoke("desktop_vitals"),
  desktopDrives: () => invoke("desktop_drives"),
  desktopPower: () => invoke("desktop_power"),
  lyricsFor: (track) => invoke("lyrics_for", { track }),
  lyricsTranslate: (lines, language) => invoke("lyrics_translate", { lines, language }),
  weatherForecast: () => invoke("weather_forecast"),
  weatherSearch: (query, language) => invoke("weather_search", { query, language }),
  recentsList: () => invoke("recents_list"),
  displaysList: () => invoke("displays_list"),
  displaysRefresh: () => invoke("displays_refresh"),
  displaysSet: (id, control, value) => invoke("displays_set", { id, control, value }),
  displaysTurnOff: () => invoke("displays_turn_off"),
  displaysRetry: (id) => invoke("displays_retry", { id }),
  displaysApplyPreset: (id) => invoke("displays_apply_preset", { id }),
  displaysTryEvening: (on) => invoke("displays_try_evening", { on }),
  displaysEveningActive: () => invoke("displays_evening_active"),
  recentsCopy: (id) => invoke("recents_copy", { id }),
  recentsOpen: (id) => invoke("recents_open", { id }),
  recentsDrag: (id) => invoke("recents_drag", { id }),
  recentsRemove: (id) => invoke("recents_remove", { id }),
  recentsClear: () => invoke("recents_clear"),
  recentsPin: (id, pinned) => invoke("recents_pin", { id, pinned }),
  getSettings: () => invoke("get_settings"),
  updateSettings: (settings) => invoke("update_settings", { settings }),
  rebuildIndex: () => invoke("rebuild_index"),
  openSettings: () => invoke("open_settings"),
  settingsWindowReady: () => invoke("settings_window_ready"),
  quitApp: () => invoke("quit_app"),
  // Scoped to this window: the global `listen` would also receive events the
  // backend aims at another window (one dock per screen).
  listen: (event, handler) =>
    getCurrentWebviewWindow().listen(event, (message) => handler(message.payload as never)),
};

export const backend: Backend = isTauriRuntime ? tauriBackend : createPreviewBackend();

/** IPC errors arrive as plain strings from Rust; normalise anything else. */
export function describeError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
