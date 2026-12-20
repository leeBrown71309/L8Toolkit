/** Mirrors the Rust types serialised over IPC (camelCase). */

export type ResultKind = "app" | "file" | "folder" | "calculator" | "web" | "url" | "command";

export interface SearchResult {
  id: string;
  kind: ResultKind;
  title: string;
  subtitle: string;
  target: string;
  iconTarget: string | null;
  /** File or executable on disk; null for Store apps, web rows, commands. */
  location: string | null;
  pinned: boolean;
  matchIndices: number[];
}

export type SectionId = "calculator" | "topHit" | "applications" | "commands" | "folders" | "files" | "web";

export interface SearchSection {
  id: SectionId;
  items: SearchResult[];
}

/** Actions executed by Rust (clipboard-only actions run in the UI). */
export type ExecuteAction =
  | "open"
  | "runAsAdmin"
  | "reveal"
  | "openWith"
  | "openInTerminal"
  | "properties"
  | "copyFile"
  | "moveToRecycleBin"
  | "pin"
  | "unpin"
  | "forget"
  | "manageApps"
  | "pasteClipboard";

export type ActionOutcome = { type: "dismissed" } | { type: "done"; message: string; refresh: boolean };

export type ThemeMode = "system" | "dark" | "light";
export type Material = "solid" | "translucent" | "mica" | "acrylic";
export type AccentColor = "ember" | "ocean" | "jade" | "rose" | "iris" | "graphite" | "system" | "custom";

export interface AppearanceSettings {
  theme: ThemeMode;
  material: Material;
  accent: AccentColor;
  /** The accent when `accent` is "custom": #rrggbb. */
  customAccent: string | null;
  /** The surface's own body color (#rrggbb) instead of the theme's black or white; the theme then follows its brightness. */
  surfaceColor: string | null;
  /** The folded shape (idle notch, status pill) takes the light theme too, instead of staying black. */
  compactFollowsTheme: boolean;
}

export type OpenSource = "hotkey" | "hover" | "tray" | "drop";

/** What the notch shows while nothing is open. */
export type NotchIdleDisplay = "visible" | "hidden";

/** How the notch is reached, whatever widget it shows. */
export interface NotchSettings {
  idleDisplay: NotchIdleDisplay;
  hoverToOpen: boolean;
  /** While hidden, pushing the pointer against the top edge of the screen opens it. */
  openFromTopEdge: boolean;
  /** The built-in screen's brightness shows in the notch when it changes. */
  brightnessBar: boolean;
}

/** Fixed (windows stop above it) or auto-hidden (the bottom edge calls it). */
export type DockMode = "reserved" | "autoHide";

/** How much an icon grows under the pointer. */
export type DockMagnification = "off" | "subtle" | "medium" | "strong";

export type AnimationSpeed = "slow" | "normal" | "fast";

export interface DockAnimation {
  magnification: DockMagnification;
  /** The icons next to the hovered one grow a little too. */
  wave: boolean;
  speed: AnimationSpeed;
  /** A slight overshoot as the dock comes in. */
  bounce: boolean;
  /** Auto-hide: how long the pointer can be away before the dock goes. */
  hideDelayMs: number;
}

/** What the user puts between two icons of the dock: a thin line, or some room. */
export type Gap = "line" | "space";

/** How big the dock's icons are; medium is the original size. */
export type DockIconSize = "small" | "medium" | "large";

/** An app kept in the dock, running or not. */
export interface PinnedApp {
  path: string;
  name: string;
  /** The group it belongs to: apps sharing an id show as one icon. */
  group?: string;
  /** A line or a space right after it (for a group, its last app's counts). */
  gap?: Gap;
}

/** A folder kept in the dock: its latest files open in a fan. */
export interface StackFolder {
  path: string;
  name: string;
  /** The group it belongs to: stacks sharing an id show as one icon. */
  group?: string;
}

/** A file or folder inside a stack. */
export interface StackEntry {
  name: string;
  path: string;
  isDir: boolean;
}

/** What a place of the Start panel holds: a desktop widget, the pinned apps or the focus timer. */
export type StartSlotKind = WidgetKind | "apps" | "focus";

/** A place of the Start panel the user changed (start-slots.ts names them). */
export interface StartWidget {
  slot: string;
  kind: StartSlotKind;
  /** One of the kind's designs; empty: its first. */
  design: string;
  /** Taken away: the place stays empty. */
  hidden?: boolean;
}

export interface DockSettings {
  enabled: boolean;
  /** A dock on every screen, not only the primary one. */
  allScreens: boolean;
  mode: DockMode;
  /** The dock's own theme, material and accent (the notch has its own). */
  appearance: AppearanceSettings;
  pinned: PinnedApp[];
  /** Folders kept as stacks, after the apps. */
  stacks: StackFolder[];
  /** How many apps (or folders) a group holds at most, 2 to 10. */
  groupSize: number;
  iconSize: DockIconSize;
  /** A number or a dot on the icon of an app with something to tell. */
  showBadges: boolean;
  showRunningIndicators: boolean;
  /** A button listing the virtual desktops, after Start. */
  showDesktops: boolean;
  /** A button opening L8 Toolkit's settings, at the end. */
  showSettingsButton: boolean;
  /** What the Start button opens: L8's Start panel or Windows' Start menu. */
  startMenu: StartMenuKind;
  startLayout: StartLayout;
  /** What stands in the middle of the dashboard layout. */
  startCenter: StartCenter;
  /** The picture's file, best without a background (PNG, WebP). */
  startImage: string | null;
  /** Its size, in percent of what fits the panel. */
  startImageScale: number;
  /** In "All apps", the picture slides to the left and the list takes the right. */
  startImageSlides: boolean;
  /** The places of the Start panel whose widget the user changed; the others keep theirs. */
  startWidgets: StartWidget[];
  /** The Windows key alone opens L8's Start panel, not Windows' Start menu. */
  startWindowsKey: boolean;
  runningIndicator: RunningIndicator;
  /** The Start panel's phone card (Phone Link). */
  startShowPhone: boolean;
  /** The Start panel dims and lightly blurs the screen behind it. */
  startBackdrop: boolean;
  /** The mouse wheel over the dock turns the volume up and down. */
  wheelVolume: boolean;
  /** The keyboard's volume keys show the dock's volume bar, not Windows' own. */
  keyVolume: boolean;
  /** The level in numbers inside the dock's volume bar. */
  volumePercent: boolean;
  animation: DockAnimation;
}

/** An item of the status area, the pill in the top-right corner. */
export type StatusItem =
  | "tray"
  | "bluetooth"
  | "network"
  | "sound"
  | "battery"
  | "clock"
  // Optional ones, off until the user adds them.
  | "nightLight"
  | "airplane"
  | "doNotDisturb"
  | "keyboard"
  | "project"
  | "hotspot"
  | "vpn";

export interface StatusAreaSettings {
  enabled: boolean;
  /** Visible at rest, or folded into the top edge (the notch has its own). */
  idleDisplay: NotchIdleDisplay;
  /** The items shown, left to right. */
  items: StatusItem[];
  /** The charge in numbers beside the battery icon. */
  batteryPercent: boolean;
  /** The level in numbers inside the volume gauge. */
  volumePercent: boolean;
  /** The date beside the time. */
  clockDate: boolean;
  /** L8's warm screen tint, applied while its item is on the pill. */
  nightLight: boolean;
  /** Its warmth, 10 to 100. */
  nightLightWarmth: number;
  /** The status area's own theme, material and accent. */
  appearance: AppearanceSettings;
  /** The pill's body is drawn; off, the icons float on the wallpaper. */
  showShape: boolean;
  /** A faint light along the pill's lower edge. */
  glow: boolean;
}

/** Always behind the windows, or away until the shortcut brings them in front. */
export type DesktopDisplayMode = "fixed" | "onDemand";

/** How the desktop widgets come and go. */
export type DesktopTransition = "notch" | "edges" | "cascade" | "fade";

export type TemperatureUnit = "celsius" | "fahrenheit";

/** A city picked for the weather. */
export interface WeatherPlace {
  name: string;
  /** "Auvergne-Rhône-Alpes, France". */
  region: string;
  latitude: number;
  longitude: number;
}

export interface WeatherSettings {
  /** null: no city yet, and nothing is asked to the weather service. */
  place: WeatherPlace | null;
  unit: TemperatureUnit;
}

export interface LyricsSettings {
  /** The language lyrics are translated into; empty: the app's. */
  language: string;
}

/** The desktop widgets' settings; the widgets themselves are in DesktopSnapshot. */
export interface DesktopSettings {
  enabled: boolean;
  displayMode: DesktopDisplayMode;
  /** Widgets on every screen, not only the primary one. */
  allScreens: boolean;
  hotkey: string;
  /** Widgets cannot be moved or resized outside the edit mode. */
  locked: boolean;
  /** Explorer's desktop icons are hidden while the widgets are on. */
  hideIcons: boolean;
  weather: WeatherSettings;
  lyrics: LyricsSettings;
  /** The widgets only: what adds and edits them looks like the dock. */
  appearance: AppearanceSettings;
  transition: DesktopTransition;
  speed: AnimationSpeed;
}

export type WidgetKind =
  | "clock"
  | "calendar"
  | "weather"
  | "system"
  | "storage"
  | "battery"
  | "music"
  | "lyrics"
  | "group";

/** What a design can show or leave out (which ones it has: widget-kinds.ts). */
export type WidgetPart = "date" | "seconds" | "weather" | "gauges" | "translation";

/** What each one covers depends on the kind and its design (widget-kinds.ts). */
export type WidgetSize = "small" | "medium" | "wide" | "large" | "huge";

/** An app, a folder or a file a group opens. It is only referred to, never moved. */
export interface GroupItem {
  name: string;
  target: string;
  /** What its icon is read from, when it is not `target`. */
  icon?: string;
}

/** A widget and its place on the grid of its screen. */
export interface DesktopWidget {
  id: string;
  kind: WidgetKind;
  size: WidgetSize;
  column: number;
  row: number;
  /** One of the kind's designs (widget-kinds.ts); empty: its first one. */
  design: string;
  /** Without its card, written on the wallpaper. */
  bare: boolean;
  /** Neither moved, resized nor removed by a drag or a stray click, even in the edit mode. */
  locked: boolean;
  /** One of the fonts of layout/fonts.ts; empty: the design's own. */
  font: string;
  /** One of the colours of layout/colors.ts; missing or empty: the design's own. */
  color?: string;
  /** The parts switched on or off by hand; the others follow the design. */
  parts: Partial<Record<WidgetPart, boolean>>;
  /** A group's name. */
  name: string;
  items: GroupItem[];
}

/** Where the widgets should be now. */
export interface DesktopStage {
  shown: boolean;
  /** Above the other windows. */
  front: boolean;
  editing: boolean;
}

export interface DesktopSnapshot {
  /** null: this screen never had widgets. */
  widgets: DesktopWidget[] | null;
  stage: DesktopStage;
  /** Height taken at the bottom by the dock or the taskbar (CSS px). */
  bottomInset: number;
  primary: boolean;
}

/** How busy the PC is right now. */
export interface Vitals {
  /** Share of the processor in use, 0 to 100. */
  cpu: number;
  /** Physical memory, in bytes. */
  memory: { used: number; total: number } | null;
  /** null where Windows does not count it. */
  gpu: number | null;
  /** Bytes per second. */
  network: { down: number; up: number };
  uptimeMinutes: number;
}

/** A drive and what is left on it, in bytes. */
export interface DriveUsage {
  /** "C:". */
  letter: string;
  /** Empty when the drive has no name. */
  label: string;
  free: number;
  total: number;
  /** The one Windows runs from. */
  system: boolean;
}

export type Sky = "clear" | "partlyCloudy" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export interface HourWeather {
  atMs: number;
  temperature: number;
  sky: Sky;
  daylight: boolean;
}

export interface DayWeather {
  atMs: number;
  high: number;
  low: number;
  sky: Sky;
  /** Percent; null when the forecast does not say. */
  rainChance: number | null;
}

export interface Forecast {
  place: string;
  /** The place's own time zone (IANA name): its hours and days are read in it. */
  timeZone: string;
  unit: TemperatureUnit;
  updatedAtMs: number;
  now: {
    temperature: number;
    feelsLike: number;
    sky: Sky;
    daylight: boolean;
    humidity: number;
    /** km/h. */
    wind: number;
  };
  hours: HourWeather[];
  /** Today first. */
  days: DayWeather[];
}

/** Something lying on the user's Desktop. */
export interface DesktopItem {
  name: string;
  path: string;
  kind: "app" | "folder" | "file";
}

export interface BatteryDetails {
  percent: number;
  charging: boolean;
  /** Windows' estimate of the time left on battery; null on mains or while it measures. */
  secondsLeft: number | null;
}

/** Windows' power mode (its three-step slider). */
export type PowerMode = "efficiency" | "balanced" | "performance";

export interface PowerStatus {
  /** null on a PC without a battery. */
  battery: BatteryDetails | null;
  onMains: boolean;
  saverOn: boolean;
  /** null where Windows has no power modes. */
  mode: PowerMode | null;
}

/** Which way sound goes through a device. */
export type AudioFlow = "output" | "input";

export interface AudioDevice {
  id: string;
  /** "Headphones (Realtek Audio)", as Windows names it. */
  name: string;
}

/** The default device of one direction and its level. */
export interface AudioEndpoint {
  deviceId: string;
  /** 0 to 1. */
  volume: number;
  muted: boolean;
}

export interface SoundSnapshot {
  /** null without any active output (or input) device. */
  output: AudioEndpoint | null;
  input: AudioEndpoint | null;
  outputs: AudioDevice[];
  inputs: AudioDevice[];
}

/** An app in the default output's mixer (all its sessions together). */
export interface AppAudio {
  /** Its executable, or "system" for system sounds. */
  id: string;
  /** Empty for system sounds (named in the user's language). */
  name: string;
  executable: string | null;
  system: boolean;
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  /** Sound is playing right now. */
  playing: boolean;
}

export interface SoundView extends SoundSnapshot {
  /** Filled only while the sound panel watches the mixer. */
  apps: AppAudio[];
}

/** How the PC reaches the network. */
export type NetworkKind = "offline" | "wired" | "wifi";

/** A Wi-Fi adapter (a PC may have its own card and a USB key). */
export interface WifiAdapter {
  id: string;
  /** Windows' name for its connection ("Wi-Fi", "Wi-Fi 2"). */
  name: string;
  /** The hardware ("Intel(R) Wi-Fi 6 AX201"). */
  description: string;
  radioOn: boolean;
  connected: boolean;
  ssid: string | null;
  signal: number | null;
}

export interface NetworkSnapshot {
  /** Every Wi-Fi adapter; the fields below sum them up (the connected one first). */
  adapters: WifiAdapter[];
  kind: NetworkKind;
  /** Windows reaches the internet (not just a local network). */
  internet: boolean;
  wifiAdapter: boolean;
  wifiOn: boolean;
  /** null when Windows hides it (see locationBlocked). */
  ssid: string | null;
  /** 0 to 100. */
  signal: number | null;
  /** Windows 11 shows Wi-Fi names to apps only with the location permission, and it is off. */
  locationBlocked: boolean;
}

export interface WifiNetwork {
  ssid: string;
  /** 0 to 100. */
  signal: number;
  secured: boolean;
  connected: boolean;
  /** Windows joined it before: it connects without a password. */
  known: boolean;
}

export interface WifiScan {
  networks: WifiNetwork[];
  locationBlocked: boolean;
}

/** An icon another app keeps in the notification area. */
export interface TrayIconView {
  id: string;
  tooltip: string;
  /** PNG data URL. */
  icon: string;
}

/** A click on a background app's icon, passed on to the app. */
export type TrayClick = "left" | "right" | "double";

/** A paired Bluetooth device. */
export interface BluetoothDevice {
  id: string;
  name: string;
  connected: boolean;
}

export interface BluetoothSnapshot {
  /** The PC has a Bluetooth radio. */
  available: boolean;
  on: boolean;
  /** Paired devices, connected ones first. */
  devices: BluetoothDevice[];
}

/** The keyboard layout typed into the focused window. */
export interface KeyboardLayout {
  /** Short code of the language ("FR"). */
  code: string;
  /** Full name ("Français (France)"). */
  name: string;
  /** How many layouts can be switched between. */
  count: number;
}

/**
 * The optional quick settings. A switch the PC does not have (no radio, no
 * connection to share) is null, and its item stays off the pill.
 */
export interface QuickSettings {
  /** L8's own warm tint (not Windows' night light, which apps cannot switch). */
  nightLight: boolean | null;
  /** Its warmth, 10 to 100. */
  nightLightWarmth: number;
  airplaneMode: boolean | null;
  doNotDisturb: boolean;
  keyboard: KeyboardLayout;
  /** The VPN connections that are up. */
  vpn: { name: string }[];
  hotspot: boolean | null;
}

/** How the screens are used (Windows' Win+P menu). */
export type ProjectionMode = "pcScreenOnly" | "duplicate" | "extend" | "secondScreenOnly";

export interface StatusAreaSnapshot {
  power: PowerStatus | null;
  sound: SoundView;
  network: NetworkSnapshot;
  tray: TrayIconView[];
  bluetooth: BluetoothSnapshot;
  quick: QuickSettings;
}

/** A rectangle the status area draws, in CSS px from its window's top left. */
export interface DrawnRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A Windows Settings page the status panels link to. */
export type SystemPage =
  | "power"
  | "network"
  | "sound"
  | "dateTime"
  | "notifications"
  | "wifiNetworks"
  | "location"
  | "bluetooth"
  | "airplaneMode"
  | "vpn"
  | "hotspot"
  | "language";

export interface DockWindow {
  handle: number;
  title: string;
  minimized: boolean;
}

/** One app in the dock, with its open windows (topmost first). */
export interface DockApp {
  id: string;
  executable: string | null;
  name: string;
  windows: DockWindow[];
  active: boolean;
  /** Kept in the dock when it has no window. */
  pinned: boolean;
  /** The group it belongs to (pinned apps only): its apps show as one icon. */
  group: string | null;
  /** A line or a space the user put right after it. */
  gap: Gap | null;
  /** What its windows' titles count (unread messages), 0 for nothing. */
  badge: number;
  /** A window of it asks for attention. */
  attention: boolean;
}

/** Something to pick in an app's jump list (a task, a file, a URL). */
export interface JumpItem {
  title: string;
  target: string;
  /** What its icon is read from, when known. */
  icon: string | null;
  /** A line between tasks rather than an item. */
  separator: boolean;
}

export type JumpCategoryKind = "pinned" | "custom" | "recent" | "frequent" | "tasks";

export interface JumpCategory {
  kind: JumpCategoryKind;
  /** The app's own name for a custom category. */
  name: string | null;
  items: JumpItem[];
}

export type DockMenuAction =
  | "open"
  | "newWindow"
  | "pin"
  | "unpin"
  | "removeFromGroup"
  | "addSeparator"
  | "addSpace"
  | "removeGap"
  | "reveal"
  | "close"
  | "settings";

export interface DockMenuEntry {
  action: DockMenuAction;
  /** Windows a "close" entry closes. */
  count: number;
}

export interface PopoverApp {
  id: string;
  name: string;
  executable: string | null;
}

export interface PreviewWindow {
  handle: number;
  title: string;
  /** Width over height of the window. */
  aspect: number;
  minimized: boolean;
  active: boolean;
  /** The app it belongs to (its icon): previews of a group mix several apps. */
  executable: string | null;
}

/** An app of a group's small dock, with its windows. */
export interface GroupMember {
  app: PopoverApp;
  windows: PreviewWindow[];
  active: boolean;
}

/** An app's own menu, shown inside its group's small dock. */
export interface MemberMenu {
  app: PopoverApp;
  categories: JumpCategory[];
  entries: DockMenuEntry[];
}

/** What a context menu of the dock is about. */
export type ItemTarget = { kind: "stack"; path: string } | { kind: "group"; id: string } | { kind: "stackGroup"; id: string };

/** What a context menu of the dock offers. */
export type ItemAction = "openFolder" | "removeStack" | "ungroup" | "addSeparator" | "addSpace" | "removeGap";

/** What the dock's popover shows: a right-click menu, or window previews. */
export interface DesktopView {
  /** The user's name for it; null: "Desktop N". */
  name: string | null;
  current: boolean;
}

export type StartMenuKind = "l8" | "windows";

/**
 * How L8's Start panel is laid out: one wide panel between a top bar, a card
 * of actions and the recent apps, or a smaller one with pieces floating around.
 */
export type StartLayout = "dashboard" | "floating";
export type StartCenter = "widgets" | "image";

/** How the dock marks the apps with open windows. */
export type RunningIndicator = "dots" | "dashes" | "line";

export interface BatteryStatus {
  percent: number;
  /** On mains power (charging or full). */
  charging: boolean;
}

/** The PC at a glance, read when the Start panel opens. */
export interface SystemGlance {
  /** Null on a PC without a battery. */
  battery: BatteryStatus | null;
  memoryPercent: number | null;
  uptimeMinutes: number;
}

export interface DesktopsGlance {
  count: number;
  /** From 0. */
  current: number;
  /** The user's name for it; null: "Desktop N". */
  currentName: string | null;
}

/** The Start panel's picture, as Rust read it. */
export interface StartImageFile {
  /** A data URL. */
  source: string;
  /** GIF, animated WebP or PNG: only drawn while the panel is open. */
  animated: boolean;
}

export interface RecentApp {
  id: string;
  name: string;
  executable: string;
  /** It has a window open: choosing it brings that window forward. */
  running: boolean;
}

/** What L8's Start panel opens with. */
export interface StartOverview {
  userName: string | null;
  /** Pinned first (from the notch's search), then the most used. */
  frequent: SearchResult[];
  /** The apps worked in last, most recent first. */
  recent: RecentApp[];
  system: SystemGlance;
  desktops: DesktopsGlance;
}

/** The Start button's right-click entries (Windows' Win+X links). */
export type StartAction =
  | "installedApps"
  | "mobilityCenter"
  | "powerOptions"
  | "eventViewer"
  | "system"
  | "deviceManager"
  | "networkConnections"
  | "diskManagement"
  | "computerManagement"
  | "terminal"
  | "terminalAdmin"
  | "taskManager"
  | "settings"
  | "fileExplorer"
  | "search"
  | "run"
  | "sleep"
  | "signOut"
  | "restart"
  | "shutDown"
  | "desktop"
  | "lock"
  | "phone"
  | "account"
  | "documents"
  | "pictures"
  | "downloads";

export type PopoverContent =
  | { kind: "menu"; app: PopoverApp | null; categories: JumpCategory[]; entries: DockMenuEntry[] }
  | {
      kind: "previews";
      app: PopoverApp;
      windows: PreviewWindow[];
      /** CSS px of the dock's flat top edge: the previews stay within it. */
      maxWidth: number | null;
    }
  | { kind: "start" }
  | { kind: "desktops"; desktops: DesktopView[] }
  | { kind: "stack"; name: string; path: string; entries: StackEntry[] }
  | { kind: "group"; id: string; members: GroupMember[]; maxWidth: number | null }
  | { kind: "stackGroup"; id: string; stacks: StackFolder[]; maxWidth: number | null }
  | { kind: "itemMenu"; target: ItemTarget; title: string; entries: ItemAction[] }
  | { kind: "label"; text: string }
  | {
      kind: "launcher";
      overview: StartOverview;
      showPhone: boolean;
      /** CSS px the dock covers at the bottom of the stage. */
      dockHeight: number;
      backdrop: LauncherBackdrop;
    };

/** The speakers' master volume. */
export interface VolumeState {
  /** 0 to 1. */
  level: number;
  muted: boolean;
}

/** The screen behind the Start panel, captured small just before it shows. */
export interface LauncherBackdrop {
  /** The screen behind is dimmed (the effect is on). */
  dim: boolean;
  /** Lightly blurred, under the whole stage. */
  stage: string | null;
  /** Heavily blurred and small, behind the glass in Mica and Acrylic. */
  frost: string | null;
}

/** Where a live preview goes, in CSS pixels of the popover window. */
export interface PreviewSlot {
  handle: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DockSnapshot {
  apps: DockApp[];
  mode: DockMode;
  revealed: boolean;
}

export type WebSearchEngine = "google" | "bing" | "duckduckgo" | "brave";

export interface SpotlightSettings {
  enabled: boolean;
  hotkey: string;
  webSearchEngine: WebSearchEngine;
  indexFiles: boolean;
  extraFolders: string[];
}

export interface MusicSettings {
  enabled: boolean;
  showInNotch: boolean;
  peekOnTrackChange: boolean;
  artworkTint: boolean;
  /** Bars in the folded notch that follow the sound being played. */
  showAudioBars: boolean;
}

/** Character sets Quick Accent offers (codes stored in the settings, see characters.rs). */
export type AccentLanguage =
  | "fr" | "es" | "pt" | "de" | "it" | "nl" | "ca" | "tr" | "pl" | "ro" | "cs" | "sk" | "hu" | "hr" | "sl"
  | "nordic" | "fi" | "is" | "et" | "lv" | "lt" | "mt" | "cy" | "ga" | "sq" | "ku" | "eo" | "vi" | "mi"
  | "pinyin" | "currency" | "symbols";

/** Keys that open the accent bar and move through it. */
export type AccentTrigger = "spaceAndArrows" | "space" | "arrows";

export interface QuickAccentSettings {
  enabled: boolean;
  /** In priority order; empty means every language. */
  languages: AccentLanguage[];
  trigger: AccentTrigger;
}

/** One letter and its accents, for the settings preview. */
export interface AccentPreviewRow {
  letter: string;
  characters: string[];
}

/** What the accent bar shows, sent by quick_accent/mod.rs. */
export interface AccentBarState {
  visible: boolean;
  characters: string[];
  index: number;
}

export interface TimerSettings {
  enabled: boolean;
  /** The running timer in the folded notch. */
  showInNotch: boolean;
  /** Windows notification when a period ends. */
  notify: boolean;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  roundsBeforeLongBreak: number;
  /** The next Pomodoro phase starts by itself. */
  autoContinue: boolean;
}

export interface DisplaysSettings {
  enabled: boolean;
  /** Moving one screen's brightness moves the others (except `unlinked`). */
  linkBrightness: boolean;
  /** Monitor ids that keep their own brightness while linked. */
  unlinked: string[];
  /** Named sets of screen settings, applied in one click. */
  presets: DisplayPreset[];
  evening: EveningMode;
}

/** Settings of every screen, by monitor id. */
export type ScreenValues = Record<string, ProfileValues>;

export interface DisplayPreset {
  id: string;
  name: string;
  screens: ScreenValues;
}

export interface ProfileValues {
  brightness: number | null;
  contrast: number | null;
  colorPreset: number | null;
}

/**
 * From `startMinutes` to `endMinutes` (after midnight) the screens take
 * `screens`, then get back the settings they had before.
 */
export interface EveningMode {
  enabled: boolean;
  startMinutes: number;
  endMinutes: number;
  screens: ScreenValues;
}

export interface RecentsSettings {
  enabled: boolean;
  /** How many items are kept. */
  limit: number;
  /** The notch briefly shows a new screenshot. */
  screenshotPeek: boolean;
  /** Copies from password managers are kept (never shown in clear). */
  keepPasswordManagerItems: boolean;
}

export type LanguagePreference = "system" | "en" | "fr";

export interface AppSettings {
  schemaVersion: number;
  language: LanguagePreference;
  /** Light or dark for Settings; the notch and the dock each have their own. */
  appTheme: ThemeMode;
  launchAtStartup: boolean;
  /** While a fullscreen app has the focus, the search shortcut and Quick Accent let every key through. */
  pauseInFullscreen: boolean;
  /** L8 also works over apps running as administrator, through a helper Windows asks about. */
  adminHelper: boolean;
  /** A newer version found in the background installs by itself. */
  autoUpdate: boolean;
  appearance: AppearanceSettings;
  notch: NotchSettings;
  spotlight: SpotlightSettings;
  music: MusicSettings;
  quickAccent: QuickAccentSettings;
  timer: TimerSettings;
  recents: RecentsSettings;
  displays: DisplaysSettings;
  dock: DockSettings;
  statusArea: StatusAreaSettings;
  desktop: DesktopSettings;
  windowEffects: WindowEffectsSettings;
}

/** What moves with the windows of every app; off until the user wants it. */
export interface WindowEffectsSettings {
  /** Windows pour into their icon in the dock, and out of it. */
  genie: boolean;
  /** Windows wobble while they are dragged. */
  wobble: boolean;
}

/** An app's icon (or its group's) in the dock, CSS px. */
export interface DockIcon {
  key: string;
  /** Its middle, from the middle of the dock. */
  offset: number;
  width: number;
}

export interface AppStatus {
  hotkeyError: string | null;
  /** Same for the desktop widgets' shortcut. */
  desktopHotkeyError: string | null;
  appsIndexed: number;
  filesIndexed: number;
  indexingFiles: boolean;
  version: string;
  /** The development copy (`bun run app:dev`), not an installed release. */
  devBuild: boolean;
  /** The window effects are on but do not work on this Windows. */
  windowEffectsUnavailable: boolean;
}

export interface SettingsSnapshot {
  settings: AppSettings;
  status: AppStatus;
  /** Windows accent color as "#rrggbb", when readable. */
  systemAccentColor: string | null;
  /** Language actually used ("system" resolved by Rust against Windows). */
  effectiveLanguage: "en" | "fr";
}

/** What the OS media session reports (Spotify, browsers, players). */
export interface NowPlaying {
  title: string;
  artist: string;
  album: string;
  sourceName: string;
  sourceLaunchTarget: string | null;
  /** Cover art or video thumbnail, as a data URL. */
  artwork: string | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  /** Unix time (ms) at which positionMs was read. */
  updatedAtMs: number;
  canToggle: boolean;
  canNext: boolean;
  canPrevious: boolean;
  canSeek: boolean;
  /** null: the player has no such thing to switch. */
  shuffle: boolean | null;
  repeat: RepeatMode | null;
}

/** What starts again: nothing, the track, the whole list. */
export type RepeatMode = "off" | "track" | "list";

export type PlaybackRequest =
  | { type: "togglePlayPause" }
  | { type: "next" }
  | { type: "previous" }
  | { type: "seek"; positionMs: number }
  | { type: "setShuffle"; active: boolean }
  | { type: "setRepeat"; mode: RepeatMode };

export interface LyricLine {
  /** When it is sung, from the start of the track; 0 when the lyrics are not timed. */
  atMs: number;
  /** Empty between two verses. */
  text: string;
  /** When each word is sung; empty when only the line is timed. */
  words: LyricWord[];
}

export interface LyricWord {
  atMs: number;
  endMs: number;
  /** With the space that follows it. */
  text: string;
}

export interface Lyrics {
  /** Each line comes with its time. */
  synced: boolean;
  instrumental: boolean;
  lines: LyricLine[];
}

/** What lyrics are looked for with. */
export interface TrackQuery {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export type WidgetTab = "search" | "music" | "timer" | "recents" | "displays";

export type RecentKind = "text" | "image" | "files";
/** copy: Ctrl+C anywhere; screenshot: a screen capture; shelf: dropped on the notch. */
export type RecentOrigin = "copy" | "screenshot" | "shelf";

export interface RecentFile {
  path: string;
  name: string;
  /** False once the file was moved or deleted. */
  exists: boolean;
}

/** One Recents item, mirrored from recents/mod.rs. */
export interface RecentView {
  id: string;
  kind: RecentKind;
  origin: RecentOrigin;
  createdAtMs: number;
  /** The beginning of a text; null for sensitive items. */
  preview: string | null;
  textLength: number;
  files: RecentFile[];
  /** Small PNG data URL: the image, or the first file's Windows thumbnail. */
  thumbnail: string | null;
  imageSize: [number, number] | null;
  /** Copied from a password manager: never shown in clear. */
  sensitive: boolean;
  sourceApp: string | null;
  /** Kept at the head of the list until unpinned. */
  pinned: boolean;
}

/** Files dragged over the notch (Rust keeps the dropped ones itself). */
export type FileDragEvent = { type: "enter" | "leave" | "drop" };

export type TimerMode = "countdown" | "pomodoro";
export type PomodoroPhase = "focus" | "shortBreak" | "longBreak";
export type TimerStatus = "idle" | "running" | "paused";

/** Mirrors timer/machine.rs. While running, time left is derived from `endsAtMs`. */
export interface TimerSnapshot {
  mode: TimerMode;
  status: TimerStatus;
  phase: PomodoroPhase | null;
  durationMs: number;
  remainingMs: number;
  /** Unix time (ms) at which the period ends, while running. */
  endsAtMs: number | null;
  completedFocus: number;
  rounds: number;
  updatedAtMs: number;
}

/** A period came to its end (timer/machine.rs). */
export interface TimerFinished {
  mode: TimerMode;
  phase: PomodoroPhase | null;
  nextPhase: PomodoroPhase | null;
  continued: boolean;
}

export type TimerRequest =
  | { type: "startCountdown"; durationMs: number }
  | { type: "startPomodoro" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "reset" }
  | { type: "addTime"; deltaMs: number }
  | { type: "skip" };

/** In-app update progress, mirrored from updates.rs. */
export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "upToDate" }
  | { status: "available"; version: string; notes: string; publishedAtMs: number | null }
  | { status: "downloading"; version: string; downloadedBytes: number; totalBytes: number | null }
  | { status: "installing"; version: string }
  | { status: "failed"; message: string };

export interface NotchSnapshot {
  isOpen: boolean;
}

/** Where the pointer rested: the notch, or the bubble of a second activity beside it. */
export type HoverZone = "notch" | "bubble";

export interface NotchOpenedPayload {
  source: OpenSource;
  zone?: HoverZone;
  /** Screen behind the notch (Acrylic material), as a PNG data URL. */
  backdrop?: string | null;
}

/** Mirrors displays/caps.rs. */
export type DisplayControl = "brightness" | "contrast" | "volume" | "mute" | "input" | "colorPreset";

/**
 * probing: being asked what it supports; unsupported: no DDC/CI answer
 * (off in its menu, a dock, a TV); blocked: set aside after a crash.
 */
export type DisplayStatus = "probing" | "ready" | "unsupported" | "blocked";

/** Mirrors displays/mod.rs. Levels are percentages, null when not supported. */
export interface DisplayView {
  id: string;
  /** Model name; empty for most built-in panels. */
  name: string;
  internal: boolean;
  primary: boolean;
  status: DisplayStatus;
  brightness: number | null;
  contrast: number | null;
  volume: number | null;
  muted: boolean | null;
  /** Current input source (MCCS value) and the ones the monitor lists. */
  input: number | null;
  inputs: number[];
  /** Current color preset (MCCS value) and the ones the monitor lists. */
  colorPreset: number | null;
  colorPresets: number[];
}
