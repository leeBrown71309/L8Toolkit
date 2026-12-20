//! User preferences, persisted as JSON in the app config directory.

use std::path::PathBuf;
use std::sync::RwLock;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::i18n::{Language, LanguagePreference};
use crate::json_file;
use crate::platform;
use crate::quick_accent::{AccentLanguage, AccentTrigger};

pub const DEFAULT_SPOTLIGHT_HOTKEY: &str = "Alt+Space";
pub const DEFAULT_DESKTOP_HOTKEY: &str = "Alt+Shift+Space";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WebSearchEngine {
    #[default]
    Google,
    Bing,
    DuckDuckGo,
    Brave,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpotlightSettings {
    pub enabled: bool,
    pub hotkey: String,
    /// Moved to `NotchSettings::idle_display` (schema 3): read once by
    /// `migrate`, never written back.
    #[serde(rename = "showIdleNotch", skip_serializing)]
    pub legacy_show_idle_notch: Option<bool>,
    /// Moved to `NotchSettings::hover_to_open` (schema 3), same as above.
    #[serde(rename = "hoverToOpen", skip_serializing)]
    pub legacy_hover_to_open: Option<bool>,
    pub web_search_engine: WebSearchEngine,
    pub index_files: bool,
    /// Folders indexed in addition to the standard user folders.
    pub extra_folders: Vec<String>,
}

impl Default for SpotlightSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            hotkey: DEFAULT_SPOTLIGHT_HOTKEY.to_string(),
            legacy_show_idle_notch: None,
            legacy_hover_to_open: None,
            web_search_engine: WebSearchEngine::Google,
            index_files: true,
            extra_folders: Vec::new(),
        }
    }
}

/// What the notch shows while nothing is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotchIdleDisplay {
    /// The small black notch stays at the top of the screen.
    #[default]
    Visible,
    /// Nothing on screen until a shortcut, the top edge or an activity
    /// (music, a timer) calls the notch.
    Hidden,
}

/// How the notch is reached, whatever widget it shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NotchSettings {
    pub idle_display: NotchIdleDisplay,
    /// Expand the notch when the pointer rests on it.
    pub hover_to_open: bool,
    /// While hidden, pushing the pointer against the top edge of the screen,
    /// above where the notch lives, opens it (like an auto-hidden taskbar).
    pub open_from_top_edge: bool,
    /// The built-in screen's brightness shows in the notch when it changes.
    pub brightness_bar: bool,
}

impl Default for NotchSettings {
    fn default() -> Self {
        Self {
            idle_display: NotchIdleDisplay::Visible,
            hover_to_open: true,
            open_from_top_edge: true,
            brightness_bar: true,
        }
    }
}

/// Where the dock lives at the bottom of the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DockMode {
    /// Always shown; maximised windows stop above it.
    #[default]
    Reserved,
    /// Slides away, and comes back when the pointer reaches the bottom edge.
    AutoHide,
}

/// How much an icon grows under the pointer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Magnification {
    Off,
    Subtle,
    #[default]
    Medium,
    Strong,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnimationSpeed {
    Slow,
    #[default]
    Normal,
    Fast,
}

pub const DOCK_MIN_HIDE_DELAY_MS: u32 = 100;
pub const DOCK_MAX_HIDE_DELAY_MS: u32 = 3000;
/// More would not fit on a screen's width.
pub const DOCK_MAX_PINNED: usize = 30;
/// Folders kept as stacks.
pub const DOCK_MAX_STACKS: usize = 6;
/// How many apps a group holds: at least two, at most ten, five unless the user says.
pub const DOCK_MIN_GROUP_SIZE: u8 = 2;
pub const DOCK_MAX_GROUP_SIZE: u8 = 10;
pub const DOCK_DEFAULT_GROUP_SIZE: u8 = 5;

/// The dock's motion, all of it adjustable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DockAnimation {
    pub magnification: Magnification,
    /// The icons next to the hovered one grow a little too (a wave), or not.
    pub wave: bool,
    pub speed: AnimationSpeed,
    /// The dock settles with a slight overshoot when it comes in.
    pub bounce: bool,
    /// Auto-hide: how long the pointer can be away before the dock goes.
    pub hide_delay_ms: u32,
}

impl Default for DockAnimation {
    fn default() -> Self {
        Self {
            magnification: Magnification::Medium,
            wave: true,
            speed: AnimationSpeed::Normal,
            bounce: true,
            hide_delay_ms: 500,
        }
    }
}

/// An app kept in the dock, running or not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedApp {
    /// The executable it launches; also how its windows are recognised.
    pub path: String,
    pub name: String,
    /// The group it belongs to: apps with the same id show as one icon in the
    /// dock, which opens a small dock of them. A group has at least two apps.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// A line or an empty space the user put right after it in the dock. It
    /// follows the app when the icons are reordered; for a group, the one on
    /// its last app counts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gap: Option<Gap>,
}

impl PinnedApp {
    pub fn new(path: impl Into<String>, name: impl Into<String>) -> Self {
        Self { path: path.into(), name: name.into(), group: None, gap: None }
    }
}

/// What the user puts between two icons of the dock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Gap {
    /// A thin line, like the one after Start.
    Line,
    /// Some empty room.
    Space,
}

/// How big the dock's icons (and so its bar) are. Medium is the original size.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DockIconSize {
    Small,
    #[default]
    Medium,
    Large,
}

/// A folder kept in the dock as a stack: its latest files open in a fan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StackFolder {
    pub path: String,
    pub name: String,
    /// The group it belongs to: stacks sharing an id show as one icon.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

impl StackFolder {
    pub fn new(path: impl Into<String>, name: impl Into<String>) -> Self {
        Self { path: path.into(), name: name.into(), group: None }
    }
}

/// Takes the group off the items left alone in theirs: a group of one is no group.
fn dissolve_lonely_groups<T>(items: &mut [T], group: impl Fn(&mut T) -> &mut Option<String>) {
    let mut members: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for item in items.iter_mut() {
        if let Some(id) = group(item).clone() {
            *members.entry(id).or_default() += 1;
        }
    }
    for item in items.iter_mut() {
        let slot = group(item);
        if slot.as_ref().is_some_and(|id| members.get(id).copied().unwrap_or(0) < 2) {
            *slot = None;
        }
    }
}

/// How the dock marks the apps with open windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunningIndicator {
    /// A dot per window, up to three.
    #[default]
    Dots,
    /// A short dash per window, up to three.
    Dashes,
    /// One line under the icon, longer with more windows.
    Line,
}

/// What the dock's Start button opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StartMenuKind {
    /// L8's own Start panel.
    #[default]
    L8,
    /// Windows' Start menu.
    Windows,
}

/// Percent. Keep in sync with `start-panel-group.tsx`.
const START_IMAGE_MIN_SCALE: u16 = 50;
const START_IMAGE_MAX_SCALE: u16 = 200;
const START_IMAGE_DEFAULT_SCALE: u16 = 100;
/// More places than the Start panel has.
const START_WIDGETS_MAX: usize = 16;
/// A place, a kind or a design, as the page names them.
const START_WIDGET_NAME_MAX: usize = 24;

/// One of the Start panel's places the user changed: another widget there, or none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartWidget {
    /// The place, as the page names it.
    pub slot: String,
    /// A desktop widget's kind and design (`widget-kinds.ts`), or one of the panel's own cards.
    pub kind: String,
    #[serde(default)]
    pub design: String,
    /// Taken away: the place stays empty.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
}

impl StartWidget {
    /// Short names in plain lowercase letters: the page knows what they mean.
    fn is_valid(&self) -> bool {
        let is_name = |name: &str| {
            name.len() <= START_WIDGET_NAME_MAX && name.bytes().all(|byte| byte.is_ascii_lowercase() || byte == b'-')
        };
        !self.slot.is_empty()
            && !self.kind.is_empty()
            && is_name(&self.slot)
            && is_name(&self.kind)
            && is_name(&self.design)
    }
}

/// How L8's Start panel is laid out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StartLayout {
    /// One wide panel between a top bar, a card of actions and the recent apps.
    #[default]
    Dashboard,
    /// A smaller panel with separate pieces floating around it.
    Floating,
}

/// What stands in the middle of the dashboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StartCenter {
    #[default]
    Widgets,
    /// A picture of the user's (`start_image`), widgets on each side of it.
    Image,
}

/// L8's dock, in place of the Windows taskbar while enabled.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DockSettings {
    pub enabled: bool,
    /// A dock on every screen, not only the primary one (the notch and the
    /// status area stay on the primary screen).
    pub all_screens: bool,
    pub mode: DockMode,
    /// Theme, material and accent of the dock: the notch has its own.
    pub appearance: AppearanceSettings,
    /// In the order the user sees them.
    pub pinned: Vec<PinnedApp>,
    /// Folders kept as stacks, after the apps.
    pub stacks: Vec<StackFolder>,
    /// How many apps (or folders) a group holds at most.
    pub group_size: u8,
    pub icon_size: DockIconSize,
    /// A number or a dot on the icon of an app that has something to tell
    /// (unread messages in its title, a window asking for attention).
    pub show_badges: bool,
    /// Marks under apps with open windows.
    pub show_running_indicators: bool,
    pub running_indicator: RunningIndicator,
    /// A button listing the virtual desktops (switch, add), after Start.
    pub show_desktops: bool,
    /// A button opening L8 Toolkit's settings, next to Start.
    pub show_settings_button: bool,
    pub start_menu: StartMenuKind,
    pub start_layout: StartLayout,
    pub start_center: StartCenter,
    /// The picture's file, best without a background (PNG, WebP).
    pub start_image: Option<String>,
    /// Its size, in percent of what fits the panel.
    pub start_image_scale: u16,
    /// In "All apps", the picture slides to the left and the list takes the right.
    pub start_image_slides: bool,
    /// The places of the Start panel whose widget the user changed; the others keep theirs.
    pub start_widgets: Vec<StartWidget>,
    /// The Windows key alone opens L8's Start panel, not Windows' Start menu.
    pub start_windows_key: bool,
    /// The Start panel's phone card (Phone Link), for those who use it.
    pub start_show_phone: bool,
    /// The Start panel dims and lightly blurs the screen behind it.
    pub start_backdrop: bool,
    /// The mouse wheel over the dock turns the volume up and down.
    pub wheel_volume: bool,
    /// The keyboard's volume keys show the dock's volume bar, not Windows' own.
    pub key_volume: bool,
    /// The level in numbers inside the dock's volume bar.
    pub volume_percent: bool,
    pub animation: DockAnimation,
}

impl Default for DockSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            all_screens: false,
            mode: DockMode::Reserved,
            appearance: AppearanceSettings::default(),
            pinned: Vec::new(),
            stacks: Vec::new(),
            group_size: DOCK_DEFAULT_GROUP_SIZE,
            icon_size: DockIconSize::default(),
            show_badges: true,
            show_running_indicators: true,
            running_indicator: RunningIndicator::default(),
            show_desktops: false,
            show_settings_button: true,
            start_menu: StartMenuKind::L8,
            start_layout: StartLayout::default(),
            start_center: StartCenter::default(),
            start_image: None,
            start_image_scale: START_IMAGE_DEFAULT_SCALE,
            start_image_slides: true,
            start_widgets: Vec::new(),
            start_windows_key: true,
            start_show_phone: false,
            start_backdrop: true,
            wheel_volume: true,
            key_volume: true,
            volume_percent: true,
            animation: DockAnimation::default(),
        }
    }
}

impl DockSettings {
    pub fn sanitized(mut self) -> Self {
        self.animation.hide_delay_ms =
            self.animation.hide_delay_ms.clamp(DOCK_MIN_HIDE_DELAY_MS, DOCK_MAX_HIDE_DELAY_MS);
        self.start_image_scale = self.start_image_scale.clamp(START_IMAGE_MIN_SCALE, START_IMAGE_MAX_SCALE);
        let mut slots = std::collections::HashSet::new();
        self.start_widgets.retain(|widget| widget.is_valid() && slots.insert(widget.slot.clone()));
        self.start_widgets.truncate(START_WIDGETS_MAX);
        self.group_size = self.group_size.clamp(DOCK_MIN_GROUP_SIZE, DOCK_MAX_GROUP_SIZE);
        let mut seen = std::collections::HashSet::new();
        self.pinned.retain(|app| !app.path.trim().is_empty() && seen.insert(app.path.to_lowercase()));
        self.pinned.truncate(DOCK_MAX_PINNED);
        dissolve_lonely_groups(&mut self.pinned, |app| &mut app.group);
        let mut seen_stacks = std::collections::HashSet::new();
        self.stacks.retain(|stack| !stack.path.trim().is_empty() && seen_stacks.insert(stack.path.to_lowercase()));
        self.stacks.truncate(DOCK_MAX_STACKS);
        dissolve_lonely_groups(&mut self.stacks, |stack| &mut stack.group);
        self
    }
}

/// An item of the status area, the pill in the top-right corner.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StatusItem {
    /// The icons other apps keep in the notification area.
    Tray,
    Bluetooth,
    Network,
    Sound,
    Battery,
    Clock,
    /// Optional, off until the user adds it: Windows' night light.
    NightLight,
    /// Optional: airplane mode.
    Airplane,
    /// Optional: do not disturb.
    DoNotDisturb,
    /// Optional: the keyboard layout in use.
    Keyboard,
    /// Optional: the Win+P screen modes.
    Project,
    /// Optional: the mobile hotspot.
    Hotspot,
    /// Optional: VPN connections.
    Vpn,
}

impl StatusItem {
    /// Every item the pill can hold, in the order offered in the settings
    /// (the page keeps the same list; this one guards the defaults in tests).
    #[cfg(test)]
    pub const ALL: [StatusItem; 13] = [
        StatusItem::Tray,
        StatusItem::Bluetooth,
        StatusItem::Network,
        StatusItem::Sound,
        StatusItem::Battery,
        StatusItem::Clock,
        StatusItem::NightLight,
        StatusItem::Airplane,
        StatusItem::DoNotDisturb,
        StatusItem::Keyboard,
        StatusItem::Project,
        StatusItem::Hotspot,
        StatusItem::Vpn,
    ];

    /// What the pill shows until the user chooses: the optional items stay out.
    pub const DEFAULT: [StatusItem; 6] = [
        StatusItem::Tray,
        StatusItem::Bluetooth,
        StatusItem::Network,
        StatusItem::Sound,
        StatusItem::Battery,
        StatusItem::Clock,
    ];
}

/// The status area: the taskbar's system items in a pill at the top right.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StatusAreaSettings {
    pub enabled: bool,
    /// Visible at rest, or folded into the top edge until the pointer is pushed
    /// against it. The notch has its own, independent of this one.
    pub idle_display: NotchIdleDisplay,
    /// The items shown, left to right.
    pub items: Vec<StatusItem>,
    /// The charge in numbers beside the battery icon.
    pub battery_percent: bool,
    /// The level in numbers inside the volume gauge.
    pub volume_percent: bool,
    /// The date beside the time.
    pub clock_date: bool,
    /// L8's warm screen tint (the night light item), applied while the item
    /// is on the pill.
    pub night_light: bool,
    /// Its warmth, from `NIGHT_LIGHT_MIN_WARMTH` to 100.
    pub night_light_warmth: u8,
    /// Theme, material and accent of the status area: the notch has its own.
    pub appearance: AppearanceSettings,
    /// The pill's body is drawn; off, the icons float on the wallpaper (the
    /// tongue and the panel keep their body, text needs one to be read).
    pub show_shape: bool,
    /// A faint light along the pill's lower edge, so it can be found on a
    /// dark wallpaper.
    pub glow: bool,
}

impl Default for StatusAreaSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            idle_display: NotchIdleDisplay::Visible,
            items: StatusItem::DEFAULT.to_vec(),
            battery_percent: true,
            volume_percent: true,
            clock_date: false,
            night_light: false,
            night_light_warmth: NIGHT_LIGHT_DEFAULT_WARMTH,
            appearance: AppearanceSettings::default(),
            show_shape: true,
            glow: true,
        }
    }
}

pub const NIGHT_LIGHT_MIN_WARMTH: u8 = 10;
pub const NIGHT_LIGHT_MAX_WARMTH: u8 = 100;
const NIGHT_LIGHT_DEFAULT_WARMTH: u8 = 50;

impl StatusAreaSettings {
    pub fn sanitized(mut self) -> Self {
        let mut seen = std::collections::HashSet::new();
        self.items.retain(|item| seen.insert(*item));
        self.night_light_warmth = self.night_light_warmth.clamp(NIGHT_LIGHT_MIN_WARMTH, NIGHT_LIGHT_MAX_WARMTH);
        self
    }

    /// The warm tint to apply now (0 to 1), if any: only while the night
    /// light item is on the pill, so it can always be switched off there.
    pub fn night_light_tint(&self) -> Option<f32> {
        let shown = self.enabled && self.items.contains(&StatusItem::NightLight);
        (shown && self.night_light).then(|| f32::from(self.night_light_warmth) / f32::from(NIGHT_LIGHT_MAX_WARMTH))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MusicSettings {
    pub enabled: bool,
    /// Live activity in the idle notch (progress light, peek on new tracks).
    pub show_in_notch: bool,
    /// Briefly expand the notch with the new track when it changes.
    pub peek_on_track_change: bool,
    /// Tint the glow and background with the cover's colors.
    pub artwork_tint: bool,
    /// Bars in the folded notch that follow the sound being played.
    pub show_audio_bars: bool,
}

impl Default for MusicSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            show_in_notch: true,
            peek_on_track_change: false,
            artwork_tint: true,
            show_audio_bars: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    System,
    #[default]
    Dark,
    Light,
}

/// What the open panel is made of. The idle notch always stays black.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Material {
    #[default]
    Solid,
    /// See-through tint, no blur (pure CSS).
    Translucent,
    /// Mica: the wallpaper, blurred and tinted.
    Mica,
    /// Frosted blur of whatever is behind the panel when it opens.
    Acrylic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccentColor {
    #[default]
    Ember,
    Ocean,
    Jade,
    Rose,
    Iris,
    Graphite,
    /// Follows the Windows accent color.
    System,
    /// The color the user typed or picked (`custom_accent`).
    Custom,
}

/// A color of the user's choice, written as `#rrggbb` in the settings file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HexColor([u8; 3]);

impl HexColor {
    /// Reads `#rrggbb` or `rrggbb` (any case); anything else is not a color.
    pub fn parse(text: &str) -> Option<Self> {
        let digits = text.trim().trim_start_matches('#');
        if digits.len() != 6 || !digits.is_ascii() {
            return None;
        }
        let channel = |at: usize| u8::from_str_radix(&digits[at..at + 2], 16).ok();
        Some(Self([channel(0)?, channel(2)?, channel(4)?]))
    }

    pub fn to_hex(self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0[0], self.0[1], self.0[2])
    }
}

impl Serialize for HexColor {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_hex())
    }
}

/// A color that cannot be read (a hand-edited file) is no color, instead of
/// making the whole settings file unreadable.
fn lenient_color<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<HexColor>, D::Error> {
    Ok(Option::<String>::deserialize(deserializer)?.and_then(|text| HexColor::parse(&text)))
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceSettings {
    pub theme: ThemeMode,
    pub material: Material,
    pub accent: AccentColor,
    /// The accent when `accent` is `Custom`.
    #[serde(deserialize_with = "lenient_color")]
    pub custom_accent: Option<HexColor>,
    /// The body color of the surface (notch, status area or dock), instead of
    /// the theme's black or white. The theme then follows its brightness.
    #[serde(deserialize_with = "lenient_color")]
    pub surface_color: Option<HexColor>,
    /// The folded shape (idle notch, status pill) takes the light theme too,
    /// instead of staying black like a camera housing.
    pub compact_follows_theme: bool,
}

/// Bumped when stored settings need a migration (see `migrate`).
pub const SETTINGS_SCHEMA_VERSION: u32 = 7;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    /// Missing in files written before versioning, hence 0 for those.
    #[serde(default)]
    pub schema_version: u32,
    pub language: LanguagePreference,
    /// Light or dark for the app's own windows (Settings); the notch and the
    /// dock each have their own.
    pub app_theme: ThemeMode,
    pub launch_at_startup: bool,
    /// While a fullscreen app (game, video) has the focus, the search
    /// shortcut and Quick Accent let every key through to it.
    pub pause_in_fullscreen: bool,
    /// A newer version found in the background installs by itself (off: the
    /// notch announces it and the user installs it).
    pub auto_update: bool,
    /// The notch's theme, material and accent (Settings follows its accent).
    pub appearance: AppearanceSettings,
    pub notch: NotchSettings,
    pub spotlight: SpotlightSettings,
    pub music: MusicSettings,
    pub quick_accent: QuickAccentSettings,
    pub timer: TimerSettings,
    pub recents: RecentsSettings,
    pub displays: DisplaysSettings,
    pub dock: DockSettings,
    pub status_area: StatusAreaSettings,
    pub desktop: DesktopSettings,
    pub window_effects: WindowEffectsSettings,
    /// L8 also works over the windows of apps running as administrator,
    /// through a helper Windows lets run with those rights (see `admin_helper`).
    pub admin_helper: bool,
}

/// How the widgets live with the windows of the other apps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DesktopDisplayMode {
    /// On the desktop, always behind the windows; the shortcut hides and shows them there.
    #[default]
    Fixed,
    /// Away until the shortcut brings them in front of the windows.
    OnDemand,
}

/// How the widgets come and go.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopTransition {
    /// Out of the notch, and back into it.
    #[default]
    Notch,
    /// From the nearest side of the screen.
    Edges,
    /// One after the other, rising a little.
    Cascade,
    Fade,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemperatureUnit {
    #[default]
    Celsius,
    Fahrenheit,
}

/// A city the user picked for the weather. Windows is never asked where the PC is.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherPlace {
    pub name: String,
    /// "Auvergne-Rhône-Alpes, France": tells apart cities of the same name.
    #[serde(default)]
    pub region: String,
    pub latitude: f64,
    pub longitude: f64,
}

impl WeatherPlace {
    pub fn is_on_earth(&self) -> bool {
        self.latitude.abs() <= 90.0 && self.longitude.abs() <= 180.0
    }
}

/// The weather widgets'. Nothing is fetched until a city is chosen.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WeatherSettings {
    pub place: Option<WeatherPlace>,
    pub unit: TemperatureUnit,
}

/// The lyrics widgets'. Whether lyrics are translated at all is up to each widget.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LyricsSettings {
    /// Empty: the app's own language.
    pub language: String,
}

/// The widgets on the desktop. Which ones, and where, is in a file of its
/// own (see `desktop::layout`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DesktopSettings {
    pub enabled: bool,
    pub display_mode: DesktopDisplayMode,
    /// Widgets on every screen, not only the primary one.
    pub all_screens: bool,
    pub hotkey: String,
    /// Widgets cannot be moved or resized outside the edit mode.
    pub locked: bool,
    /// Explorer's desktop icons are hidden while the widgets are on.
    pub hide_icons: bool,
    pub weather: WeatherSettings,
    pub lyrics: LyricsSettings,
    /// The widgets only: what adds and edits them has the dock's.
    pub appearance: AppearanceSettings,
    pub transition: DesktopTransition,
    pub speed: AnimationSpeed,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            display_mode: DesktopDisplayMode::default(),
            all_screens: false,
            hotkey: DEFAULT_DESKTOP_HOTKEY.to_string(),
            locked: false,
            hide_icons: false,
            weather: WeatherSettings::default(),
            lyrics: LyricsSettings::default(),
            appearance: AppearanceSettings::default(),
            transition: DesktopTransition::default(),
            speed: AnimationSpeed::default(),
        }
    }
}

/// What moves with the windows of every app. Both draw through a function of
/// Windows that is not documented, hence off until the user wants them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowEffectsSettings {
    /// Windows pour into their icon in the dock, and out of it.
    pub genie: bool,
    /// Windows wobble while they are dragged.
    pub wobble: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecentsSettings {
    pub enabled: bool,
    /// How many items are kept.
    pub limit: u32,
    /// The notch briefly shows a new screenshot.
    pub screenshot_peek: bool,
    /// Copies from password managers are kept (never shown in clear).
    pub keep_password_manager_items: bool,
}

impl Default for RecentsSettings {
    fn default() -> Self {
        Self { enabled: true, limit: 10, screenshot_peek: true, keep_password_manager_items: true }
    }
}

pub const RECENTS_MIN_LIMIT: u32 = 3;
pub const RECENTS_MAX_LIMIT: u32 = 50;

impl RecentsSettings {
    pub fn sanitized(mut self) -> Self {
        self.limit = self.limit.clamp(RECENTS_MIN_LIMIT, RECENTS_MAX_LIMIT);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DisplaysSettings {
    pub enabled: bool,
    /// One brightness slider drives every screen (except `unlinked` ones).
    pub link_brightness: bool,
    /// Monitor ids kept on their own slider while brightness is linked.
    pub unlinked: Vec<String>,
    /// Named sets of screen settings, applied in one click.
    pub presets: Vec<DisplayPreset>,
    pub evening: EveningMode,
}

impl Default for DisplaysSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            link_brightness: false,
            unlinked: Vec::new(),
            presets: Vec::new(),
            evening: EveningMode::default(),
        }
    }
}

pub const MAX_DISPLAY_PRESETS: usize = 8;
const MINUTES_PER_DAY: u32 = 24 * 60;

/// Settings of every screen, by monitor id.
pub type ScreenValues = std::collections::BTreeMap<String, ProfileValues>;

/// A named set of screen settings ("Movie", "Reading").
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DisplayPreset {
    pub id: String,
    pub name: String,
    pub screens: ScreenValues,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProfileValues {
    pub brightness: Option<u8>,
    pub contrast: Option<u8>,
    pub color_preset: Option<u8>,
}

/// Evening mode: from `start_minutes` to `end_minutes` (after midnight) the
/// screens take `screens`, then get back the settings they had before.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EveningMode {
    pub enabled: bool,
    pub start_minutes: u32,
    pub end_minutes: u32,
    pub screens: ScreenValues,
}

impl Default for EveningMode {
    fn default() -> Self {
        Self { enabled: false, start_minutes: 20 * 60, end_minutes: 7 * 60, screens: ScreenValues::new() }
    }
}

impl DisplaysSettings {
    pub fn sanitized(mut self) -> Self {
        self.presets.retain(|preset| !preset.id.is_empty());
        self.presets.truncate(MAX_DISPLAY_PRESETS);
        let clamp = |screens: &mut ScreenValues| {
            for values in screens.values_mut() {
                values.brightness = values.brightness.map(|level| level.min(100));
                values.contrast = values.contrast.map(|level| level.min(100));
            }
        };
        for preset in &mut self.presets {
            clamp(&mut preset.screens);
        }
        clamp(&mut self.evening.screens);
        self.evening.start_minutes %= MINUTES_PER_DAY;
        self.evening.end_minutes %= MINUTES_PER_DAY;
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TimerSettings {
    pub enabled: bool,
    /// The running timer in the folded notch (light along the edge, time left).
    pub show_in_notch: bool,
    /// Windows notification when a period ends.
    pub notify: bool,
    pub focus_minutes: u32,
    pub short_break_minutes: u32,
    pub long_break_minutes: u32,
    /// Focus sessions before a long break.
    pub rounds_before_long_break: u32,
    /// The next Pomodoro phase starts by itself.
    pub auto_continue: bool,
}

impl Default for TimerSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            show_in_notch: true,
            notify: true,
            focus_minutes: 25,
            short_break_minutes: 5,
            long_break_minutes: 15,
            rounds_before_long_break: 4,
            auto_continue: true,
        }
    }
}

impl TimerSettings {
    /// Keeps hand-edited files within sensible bounds.
    pub fn sanitized(mut self) -> Self {
        self.focus_minutes = self.focus_minutes.clamp(1, 180);
        self.short_break_minutes = self.short_break_minutes.clamp(1, 60);
        self.long_break_minutes = self.long_break_minutes.clamp(1, 120);
        self.rounds_before_long_break = self.rounds_before_long_break.clamp(1, 12);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct QuickAccentSettings {
    pub enabled: bool,
    /// Languages whose accents are offered, in priority order. Empty: all.
    pub languages: Vec<AccentLanguage>,
    pub trigger: AccentTrigger,
}

impl Default for QuickAccentSettings {
    /// The Windows display language when it has accents, otherwise all.
    fn default() -> Self {
        let system = platform::system_primary_language().and_then(AccentLanguage::from_windows_primary_language);
        Self { enabled: true, languages: system.into_iter().collect(), trigger: AccentTrigger::default() }
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            language: LanguagePreference::System,
            app_theme: ThemeMode::default(),
            launch_at_startup: false,
            pause_in_fullscreen: true,
            auto_update: false,
            appearance: AppearanceSettings::default(),
            notch: NotchSettings::default(),
            spotlight: SpotlightSettings::default(),
            music: MusicSettings::default(),
            quick_accent: QuickAccentSettings::default(),
            timer: TimerSettings::default(),
            recents: RecentsSettings::default(),
            displays: DisplaysSettings::default(),
            dock: DockSettings::default(),
            status_area: StatusAreaSettings::default(),
            desktop: DesktopSettings::default(),
            window_effects: WindowEffectsSettings::default(),
            admin_helper: false,
        }
    }
}

/// Upgrades settings written by older versions. Returns true when changed.
pub fn migrate(settings: &mut AppSettings) -> bool {
    if settings.schema_version >= SETTINGS_SCHEMA_VERSION {
        return false;
    }
    if settings.schema_version < 2 {
        // Version 1 stored `music.enabled: false` as a placeholder while the
        // widget did not exist; the user never chose it.
        settings.music.enabled = true;
    }
    if settings.schema_version < 3 {
        // Version 2 kept the notch's visibility and hover with the search.
        if let Some(show) = settings.spotlight.legacy_show_idle_notch.take() {
            settings.notch.idle_display = if show { NotchIdleDisplay::Visible } else { NotchIdleDisplay::Hidden };
        }
        if let Some(hover) = settings.spotlight.legacy_hover_to_open.take() {
            settings.notch.hover_to_open = hover;
        }
    }
    if settings.schema_version < 4 {
        // Version 3 had one appearance for everything: the dock starts with it.
        settings.dock.appearance = settings.appearance;
    }
    if settings.schema_version < 5 {
        // Version 4 drew Settings with the notch's theme: it keeps that look.
        settings.app_theme = settings.appearance.theme;
    }
    if settings.schema_version < 6 {
        // The status area has its own look from version 6: it starts with the notch's.
        settings.status_area.appearance = settings.appearance;
    }
    if settings.schema_version < 7 {
        // The desktop widgets come with version 7: they start with the dock's look.
        settings.desktop.appearance = settings.dock.appearance;
    }
    settings.schema_version = SETTINGS_SCHEMA_VERSION;
    true
}

/// Thread-safe owner of the current settings and their file.
pub struct SettingsStore {
    path: PathBuf,
    current: RwLock<AppSettings>,
}

impl SettingsStore {
    pub fn load(path: PathBuf) -> Self {
        let mut current = json_file::read_or_default::<AppSettings>(&path);
        if migrate(&mut current) {
            if let Err(error) = json_file::write_atomically(&path, &current) {
                log::warn!("Cannot save migrated settings: {error}");
            }
        }
        Self { path, current: RwLock::new(current) }
    }

    /// Language actually used for texts produced on the Rust side.
    pub fn language(&self) -> Language {
        Language::resolve(self.read(|settings| settings.language))
    }

    pub fn get(&self) -> AppSettings {
        self.current.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }

    /// Reads a single value without cloning the whole document (used by the
    /// pointer watcher, which runs 20 times per second).
    pub fn read<T>(&self, reader: impl FnOnce(&AppSettings) -> T) -> T {
        reader(&self.current.read().unwrap_or_else(|poisoned| poisoned.into_inner()))
    }

    pub fn replace(&self, next: AppSettings) -> Result<(), String> {
        json_file::write_atomically(&self.path, &next)?;
        *self.current.write().unwrap_or_else(|poisoned| poisoned.into_inner()) = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_group_of_one_app_is_no_group_and_a_group_of_two_stays() {
        let grouped =
            |path: &str, group: &str| PinnedApp { group: Some(group.to_string()), ..PinnedApp::new(path, "App") };
        let dock = DockSettings {
            pinned: vec![grouped("a", "g1"), grouped("b", "g1"), grouped("c", "g2"), PinnedApp::new("d", "App")],
            ..DockSettings::default()
        }
        .sanitized();
        assert_eq!(dock.pinned[0].group.as_deref(), Some("g1"));
        assert_eq!(dock.pinned[1].group.as_deref(), Some("g1"));
        assert!(dock.pinned[2].group.is_none(), "alone in its group");
        assert!(dock.pinned[3].group.is_none());
    }

    #[test]
    fn hex_colors_read_with_or_without_the_hash_in_any_case() {
        assert_eq!(HexColor::parse("#7A1F3D").map(HexColor::to_hex).as_deref(), Some("#7a1f3d"));
        assert_eq!(HexColor::parse(" 7a1f3d ").map(HexColor::to_hex).as_deref(), Some("#7a1f3d"));
    }

    #[test]
    fn things_that_are_not_colors_are_refused() {
        for text in ["", "#fff", "#12345", "#1234567", "#gggggg", "red", "#12345é"] {
            assert!(HexColor::parse(text).is_none(), "{text:?}");
        }
    }

    #[test]
    fn a_bad_color_in_the_file_is_dropped_without_losing_the_rest() {
        let json = r##"{"theme":"light","surfaceColor":"banana","customAccent":"#3366ff","accent":"custom"}"##;
        let appearance: AppearanceSettings = serde_json::from_str(json).expect("the rest still reads");
        assert_eq!(appearance.theme, ThemeMode::Light);
        assert_eq!(appearance.accent, AccentColor::Custom);
        assert!(appearance.surface_color.is_none());
        assert_eq!(appearance.custom_accent.map(HexColor::to_hex).as_deref(), Some("#3366ff"));
    }

    #[test]
    fn colors_are_written_as_hex_text() {
        let appearance = AppearanceSettings { surface_color: HexColor::parse("#4a1424"), ..Default::default() };
        let written = serde_json::to_value(appearance).expect("serializes");
        assert_eq!(written["surfaceColor"], "#4a1424");
        assert!(written["customAccent"].is_null());
    }

    use super::*;

    #[test]
    fn partial_documents_fill_missing_fields_with_defaults() {
        let parsed: AppSettings = serde_json::from_str(r#"{ "spotlight": { "hotkey": "Ctrl+K" } }"#).unwrap();
        assert_eq!(parsed.spotlight.hotkey, "Ctrl+K");
        assert!(parsed.spotlight.enabled);
        assert_eq!(parsed.notch, NotchSettings::default());
        assert!(!parsed.dock.enabled, "the dock never takes over the taskbar by itself");
        assert!(parsed.music.enabled);
        assert!(parsed.pause_in_fullscreen, "files written before the setting pause in fullscreen");
        assert!(!parsed.auto_update, "updates never install by themselves unless the user asked");
    }

    #[test]
    fn version_one_files_get_the_music_widget_enabled() {
        let mut legacy: AppSettings = serde_json::from_str(r#"{ "music": { "enabled": false } }"#).unwrap();
        assert_eq!(legacy.schema_version, 0);
        assert!(migrate(&mut legacy));
        assert!(legacy.music.enabled);
        assert_eq!(legacy.schema_version, SETTINGS_SCHEMA_VERSION);

        let mut current = AppSettings {
            music: MusicSettings { enabled: false, ..MusicSettings::default() },
            ..AppSettings::default()
        };
        assert!(!migrate(&mut current));
        assert!(!current.music.enabled, "a choice made after migration is kept");
    }

    #[test]
    fn version_two_notch_options_move_out_of_the_search() {
        let mut legacy: AppSettings = serde_json::from_str(
            r#"{ "schemaVersion": 2, "spotlight": { "showIdleNotch": false, "hoverToOpen": false } }"#,
        )
        .unwrap();
        assert!(migrate(&mut legacy));
        assert_eq!(legacy.notch.idle_display, NotchIdleDisplay::Hidden);
        assert!(!legacy.notch.hover_to_open);
        assert!(legacy.notch.open_from_top_edge);

        let written = serde_json::to_value(&legacy).unwrap();
        assert!(written["spotlight"].get("showIdleNotch").is_none(), "the old field is not written back");
        assert_eq!(written["notch"]["idleDisplay"], "hidden");
    }

    #[test]
    fn version_two_files_without_notch_options_keep_the_defaults() {
        let mut legacy: AppSettings = serde_json::from_str(r#"{ "schemaVersion": 2 }"#).unwrap();
        assert!(migrate(&mut legacy));
        assert_eq!(legacy.notch, NotchSettings::default());
    }

    #[test]
    fn version_three_docks_take_the_shared_appearance() {
        let mut legacy: AppSettings = serde_json::from_str(
            r#"{ "schemaVersion": 3, "appearance": { "theme": "light", "material": "mica", "accent": "jade" } }"#,
        )
        .unwrap();
        assert!(migrate(&mut legacy));
        assert_eq!(legacy.dock.appearance, legacy.appearance);
        assert_eq!(legacy.dock.appearance.material, Material::Mica);
    }

    #[test]
    fn dock_settings_are_kept_within_bounds() {
        let pinned = |path: &str| PinnedApp::new(path, "App");
        let mut dock = DockSettings {
            pinned: vec![pinned("C:\\A.exe"), pinned("c:\\a.exe"), pinned("  ")],
            ..DockSettings::default()
        };
        dock.animation.hide_delay_ms = 60_000;
        dock.start_image_scale = 900;
        let widget = |slot: &str, kind: &str| StartWidget {
            slot: slot.into(),
            kind: kind.into(),
            design: String::new(),
            hidden: false,
        };
        dock.start_widgets = vec![widget("clock", "weather"), widget("clock", "music"), widget("x", "<script>")];
        let dock = dock.sanitized();
        assert_eq!(dock.start_image_scale, START_IMAGE_MAX_SCALE);
        assert_eq!(dock.start_widgets, vec![widget("clock", "weather")], "one per place, plain names only");
        assert_eq!(dock.pinned.len(), 1, "duplicates and blanks go");
        assert_eq!(dock.animation.hide_delay_ms, DOCK_MAX_HIDE_DELAY_MS);
    }

    #[test]
    fn the_start_panel_opens_on_the_dashboard_unless_asked() {
        let parsed: AppSettings = serde_json::from_str(r#"{"dock":{"startShowPhone":true}}"#).unwrap();
        assert_eq!(parsed.dock.start_layout, StartLayout::Dashboard);
        assert_eq!(parsed.dock.start_center, StartCenter::Widgets);
        assert_eq!(parsed.dock.start_image_scale, START_IMAGE_DEFAULT_SCALE);
        assert!(parsed.dock.start_image_slides && parsed.dock.start_widgets.is_empty());
        let chosen: AppSettings = serde_json::from_str(
            r#"{"dock":{"startLayout":"floating","startCenter":"image","startImage":"C:\\a.png"}}"#,
        )
        .unwrap();
        assert_eq!(chosen.dock.start_layout, StartLayout::Floating);
        assert_eq!(chosen.dock.start_center, StartCenter::Image);
        assert_eq!(chosen.dock.start_image.as_deref(), Some("C:\\a.png"));
    }

    #[test]
    fn appearance_defaults_to_the_original_obsidian_look() {
        let parsed: AppSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(parsed.appearance.theme, ThemeMode::Dark);
        assert_eq!(parsed.appearance.material, Material::Solid);
        assert_eq!(parsed.appearance.accent, AccentColor::Ember);
    }

    #[test]
    fn status_area_starts_off_with_the_basic_items_and_drops_duplicates() {
        let parsed: AppSettings = serde_json::from_str("{}").unwrap();
        assert!(!parsed.status_area.enabled, "an update must not put a pill on the screen by itself");
        assert_eq!(parsed.status_area.items, StatusItem::DEFAULT.to_vec());
        assert!(
            StatusItem::DEFAULT.iter().all(|item| StatusItem::ALL.contains(item)),
            "the default items are among the offered ones"
        );
        assert!(
            !parsed.status_area.items.contains(&StatusItem::NightLight),
            "the optional items stay off until the user adds them"
        );
        let status = StatusAreaSettings {
            items: vec![StatusItem::Clock, StatusItem::Sound, StatusItem::Clock],
            ..StatusAreaSettings::default()
        };
        assert_eq!(status.sanitized().items, vec![StatusItem::Clock, StatusItem::Sound]);
        assert!(parsed.status_area.show_shape && parsed.status_area.glow);
        assert!(!parsed.appearance.compact_follows_theme, "the idle notch stays black unless asked");
        let json = serde_json::to_string(&StatusItem::Tray).unwrap();
        assert_eq!(json, "\"tray\"");
        assert_eq!(serde_json::to_string(&StatusItem::DoNotDisturb).unwrap(), "\"doNotDisturb\"");
        assert_eq!(serde_json::to_string(&StatusItem::NightLight).unwrap(), "\"nightLight\"");
    }

    #[test]
    fn the_night_tint_applies_only_while_its_item_is_on_the_pill() {
        let mut status = StatusAreaSettings { enabled: true, night_light: true, ..StatusAreaSettings::default() };
        assert_eq!(status.night_light_tint(), None, "not on the pill: no tint");
        status.items.push(StatusItem::NightLight);
        assert_eq!(status.night_light_tint(), Some(0.5));
        status.enabled = false;
        assert_eq!(status.night_light_tint(), None, "pill off: no tint");
        let clamped = StatusAreaSettings { night_light_warmth: 0, ..StatusAreaSettings::default() }.sanitized();
        assert_eq!(clamped.night_light_warmth, NIGHT_LIGHT_MIN_WARMTH);
    }

    #[test]
    fn desktop_widgets_start_off_with_the_docks_look() {
        let mut settings: AppSettings =
            serde_json::from_str(r#"{"schemaVersion":6,"dock":{"appearance":{"theme":"light","material":"mica"}}}"#)
                .unwrap();
        assert!(migrate(&mut settings));
        assert_eq!(settings.desktop.appearance, settings.dock.appearance);
        assert!(!settings.desktop.enabled, "an update must not put widgets on the desktop by itself");
        assert_eq!(settings.desktop.display_mode, DesktopDisplayMode::Fixed);
        assert!(settings.desktop.weather.place.is_none(), "no city, no request");
        assert_eq!(settings.desktop.hotkey, DEFAULT_DESKTOP_HOTKEY);
        assert_eq!(serde_json::to_string(&DesktopDisplayMode::OnDemand).unwrap(), "\"onDemand\"");
    }

    #[test]
    fn status_area_starts_with_the_notch_look() {
        let mut settings: AppSettings =
            serde_json::from_str(r#"{"schemaVersion":5,"appearance":{"theme":"light","accent":"jade"}}"#).unwrap();
        assert!(migrate(&mut settings));
        assert_eq!(settings.status_area.appearance.theme, ThemeMode::Light);
        assert_eq!(settings.status_area.appearance.accent, AccentColor::Jade);
        assert_eq!(settings.schema_version, SETTINGS_SCHEMA_VERSION);
    }

    #[test]
    fn search_engine_uses_lowercase_names() {
        let json = serde_json::to_string(&WebSearchEngine::DuckDuckGo).unwrap();
        assert_eq!(json, "\"duckduckgo\"");
    }
}
