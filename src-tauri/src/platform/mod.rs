//! Operating-system integration layer.
//!
//! Everything that talks to the OS directly (app enumeration, icons, focus,
//! shell execution, window shape) lives behind this facade so the rest of the
//! app stays portable. Windows is the only implemented target for now; other
//! targets get explicit "unsupported" stubs so the macOS/Linux ports only need
//! to fill in this module.

/// An application as exposed by the OS launcher (Start menu on Windows).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledApp {
    pub name: String,
    /// Opaque identifier used to launch the app and resolve its icon.
    pub launch_target: String,
    /// Executable on disk, when the app has one (Store apps do not).
    pub location: Option<String>,
}

/// How a target should be opened by the shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShellVerb {
    Open,
    RunAsAdmin,
}

/// Screen rectangle in physical pixels: (left, top, right, bottom).
pub type ScreenRect = (i32, i32, i32, i32);

/// The media session the OS considers most relevant (a playing one first).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaSnapshot {
    /// AppUserModelID of the player ("Spotify.exe", "Chrome", ...).
    pub source_app_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub playing: bool,
    /// Position extrapolated to "now", in milliseconds.
    pub position_ms: u64,
    pub duration_ms: u64,
    pub can_toggle: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
    /// None: the player has no such thing to switch.
    pub shuffle: Option<bool>,
    pub repeat: Option<RepeatMode>,
}

/// What starts again once it is over.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RepeatMode {
    Off,
    Track,
    List,
}

/// Cover art bytes as provided by the player, with their MIME type.
#[derive(Debug, Clone)]
pub struct MediaArtwork {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaCommand {
    TogglePlayPause,
    Next,
    Previous,
    Seek { position_ms: u64 },
    SetShuffle { active: bool },
    SetRepeat { mode: RepeatMode },
}

/// What the clipboard held after a change (Recents).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ClipboardContent {
    Text(String),
    /// Files copied in Explorer (paths).
    Files(Vec<String>),
    /// An image in the "PNG" clipboard format (Snipping Tool, browsers).
    Png(Vec<u8>),
    /// An image as a device-independent bitmap (CF_DIB).
    Dib(Vec<u8>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClipboardChange {
    pub content: ClipboardContent,
    /// Copied by a password manager, or tagged by the app as not for history.
    pub sensitive: bool,
    /// Executable of the app that copied, lowercase ("bitwarden.exe").
    pub source_app: Option<String>,
}

pub type ClipboardHandler = Box<dyn Fn(ClipboardChange) + Send + 'static>;

/// A drag of files over the notch's drop zone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DropZoneEvent {
    /// Files came over the zone: their paths.
    Enter(Vec<String>),
    /// They left without being dropped (or the drag was cancelled).
    Leave,
    /// They were dropped: their paths.
    Drop(Vec<String>),
}

pub type DropZoneHandler = Box<dyn Fn(DropZoneEvent) + Send + 'static>;

/// A screen in use.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DisplayInfo {
    /// Stable identity of the monitor (its device path).
    pub id: String,
    /// Where Windows shows it now (`\\.\DISPLAY1`): changes with the setup.
    pub gdi_name: String,
    /// Model name from the EDID ("DELL U2723QE"); empty for most built-in panels.
    pub name: String,
    /// A laptop's own panel (no DDC/CI, brightness through WMI).
    pub internal: bool,
    pub primary: bool,
}

/// A window the taskbar (and the dock) shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppWindow {
    /// Native handle, valid until the window closes.
    pub handle: isize,
    pub title: String,
    /// Executable on disk; None when Windows refuses to tell (elevated apps).
    pub executable: Option<String>,
    /// For a Store app drawn by ApplicationFrameHost (Settings, Calculator...):
    /// the hosted app's id, since the executable names only the host.
    pub hosted_app_id: Option<String>,
    pub minimized: bool,
    /// The window asked for attention (its taskbar button flashes) and the
    /// user has not gone to it yet.
    pub flashing: bool,
}

/// A shell link (or item) from an app's jump list, as Windows decodes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellLinkInfo {
    pub title: String,
    /// A program, a file, a folder, a URL or a shell parsing name.
    pub target: String,
    pub arguments: String,
    pub working_directory: String,
    /// Where its icon comes from (a path), when known.
    pub icon: Option<String>,
    /// A line between tasks rather than an item.
    pub separator: bool,
}

/// A category of a custom destinations file, as the app declared it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RawJumpCategory {
    Custom {
        name: String,
        links: Vec<ShellLinkInfo>,
    },
    /// The automatic list goes here (1: frequent, 2: recent).
    Known(u32),
    Tasks(Vec<ShellLinkInfo>),
}

/// The speakers' master volume.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeState {
    /// 0 to 1.
    pub level: f32,
    pub muted: bool,
}

/// The battery's charge, for the Start panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryStatus {
    pub percent: u8,
    /// On mains power (charging or full).
    pub charging: bool,
}

/// A battery's charge, as the status area shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryDetails {
    pub percent: u8,
    pub charging: bool,
    /// Windows' estimate of the time left on battery; None on mains or while
    /// it is still measuring.
    pub seconds_left: Option<u32>,
}

/// Windows' power mode (its three-step slider).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PowerMode {
    Efficiency,
    Balanced,
    Performance,
}

/// Everything the status area shows about power.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatus {
    /// None on a PC without a battery.
    pub battery: Option<BatteryDetails>,
    pub on_mains: bool,
    pub saver_on: bool,
    /// None where Windows has no power modes.
    pub mode: Option<PowerMode>,
}

/// Time spent by every core since the PC started, in 100 ns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProcessorTimes {
    pub idle: u64,
    pub total: u64,
}

/// Physical memory, in bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryUsage {
    pub used: u64,
    pub total: u64,
}

/// Bytes through the network adapters since they came up.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct NetworkTotals {
    pub received: u64,
    pub sent: u64,
}

/// A drive and what is left on it, in bytes.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveUsage {
    /// "C:".
    pub letter: String,
    /// Empty when the drive has no name.
    pub label: String,
    pub free: u64,
    pub total: u64,
    /// The one Windows runs from.
    pub system: bool,
}

/// Which way sound goes through a device.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AudioFlow {
    /// Speakers, headphones.
    Output,
    /// Microphones.
    Input,
}

/// A sound device Windows can use.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevice {
    pub id: String,
    /// "Headphones (Realtek Audio)", as Windows' sound settings name it.
    pub name: String,
}

/// The default device of one direction and its level.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioEndpoint {
    pub device_id: String,
    /// 0 to 1.
    pub volume: f32,
    pub muted: bool,
}

/// The sound devices and the default ones' levels.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundSnapshot {
    /// None without any active output (or input) device.
    pub output: Option<AudioEndpoint>,
    pub input: Option<AudioEndpoint>,
    pub outputs: Vec<AudioDevice>,
    pub inputs: Vec<AudioDevice>,
}

/// An app's sound in the default output's mixer (all its sessions together).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppAudio {
    /// Stable while the app runs: its executable, or "system" for system sounds.
    pub id: String,
    /// Empty for system sounds (the page names them in the user's language).
    pub name: String,
    pub executable: Option<String>,
    pub system: bool,
    /// 0 to 1.
    pub volume: f32,
    pub muted: bool,
    /// Sound is playing right now.
    pub playing: bool,
}

/// What changed in the sound setup.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SoundChange {
    /// A device came, went, was renamed or became the default.
    Devices,
    /// Only a default device's volume or mute.
    Levels,
}

/// Called (on a background thread) after each change; a burst of changes
/// (a slider being dragged) gives one call.
pub type SoundChangeHandler = Box<dyn Fn(SoundChange) + Send + 'static>;

/// How the PC reaches the network.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NetworkKind {
    #[default]
    Offline,
    Wired,
    Wifi,
}

/// A Wi-Fi adapter (a PC may have its own card and a USB key).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiAdapter {
    /// Stable while the adapter is plugged in.
    pub id: String,
    /// Windows' name for its connection ("Wi-Fi", "Wi-Fi 2").
    pub name: String,
    /// The hardware ("Intel(R) Wi-Fi 6 AX201").
    pub description: String,
    pub radio_on: bool,
    pub connected: bool,
    pub ssid: Option<String>,
    pub signal: Option<u8>,
}

/// The connection as the status area shows it.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkSnapshot {
    /// Every Wi-Fi adapter; the fields below sum them up (the connected one first).
    pub adapters: Vec<WifiAdapter>,
    pub kind: NetworkKind,
    /// Windows reaches the internet (not just a local network).
    pub internet: bool,
    /// The PC has a Wi-Fi adapter.
    pub wifi_adapter: bool,
    /// Its radio is on.
    pub wifi_on: bool,
    /// The connected Wi-Fi network; None when Windows hides it (see below).
    pub ssid: Option<String>,
    /// 0 to 100.
    pub signal: Option<u8>,
    /// Windows 11 shows Wi-Fi names to apps only with the location
    /// permission (Settings › Privacy › Location), and it is off.
    pub location_blocked: bool,
}

/// A Wi-Fi network in range.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetwork {
    pub ssid: String,
    /// 0 to 100.
    pub signal: u8,
    pub secured: bool,
    pub connected: bool,
    /// Windows has a profile for it (it joined before): it connects without a password.
    pub known: bool,
}

/// The networks in range, or why Windows does not list them.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiScan {
    pub networks: Vec<WifiNetwork>,
    pub location_blocked: bool,
}

/// Called (on a background thread) when the connection may have changed.
pub type NetworkChangeHandler = Box<dyn Fn() + Send + 'static>;

/// A paired Bluetooth device.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDevice {
    pub id: String,
    pub name: String,
    pub connected: bool,
}

/// Bluetooth as the status area shows it.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothSnapshot {
    /// The PC has a Bluetooth radio.
    pub available: bool,
    pub on: bool,
    /// Paired devices, connected ones first.
    pub devices: Vec<BluetoothDevice>,
}

/// Called (on a Windows thread) when the radio or a paired device changed.
pub type BluetoothChangeHandler = Box<dyn Fn() + Send + 'static>;

/// The keyboard layout typed into the focused window.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardLayout {
    /// Short code of the language ("FR", "EN").
    pub code: String,
    /// Full name ("Français (France)").
    pub name: String,
    /// How many layouts the user can switch between.
    pub count: u32,
}

/// A VPN connection that is up.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VpnConnection {
    pub name: String,
}

/// The switches of Windows' quick settings the status area can offer. A
/// switch the PC does not have (no radio, no tethering) is `None`.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickSettings {
    /// L8's own warm tint (a setting, not read from Windows).
    pub night_light: Option<bool>,
    /// Its warmth, 0 to 100.
    pub night_light_warmth: u8,
    pub airplane_mode: Option<bool>,
    pub do_not_disturb: bool,
    pub keyboard: KeyboardLayout,
    pub vpn: Vec<VpnConnection>,
    pub hotspot: Option<bool>,
}

/// Which quick settings to read: each one costs a system call, so only the
/// ones the user put on the pill are asked for.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct QuickWanted {
    pub airplane_mode: bool,
    pub do_not_disturb: bool,
    pub keyboard: bool,
    pub vpn: bool,
    pub hotspot: bool,
}

impl QuickWanted {
    pub fn any(self) -> bool {
        self.airplane_mode || self.do_not_disturb || self.keyboard || self.vpn || self.hotspot
    }
}

/// How the screens are used (Windows' Win+P menu).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectionMode {
    PcScreenOnly,
    Duplicate,
    Extend,
    SecondScreenOnly,
}

/// An icon another app keeps in the notification area.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayIcon {
    /// Stable while the icon lives (its owner window and id, or its GUID).
    pub id: String,
    pub tooltip: String,
    /// The icon drawn at 32 px, straight RGBA.
    pub rgba: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub executable: Option<String>,
}

/// A click on a notification-area icon, passed on to its app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TrayClick {
    Left,
    Right,
    Double,
}

/// Called (on the tray thread) with every icon after a change.
pub type TrayChangeHandler = Box<dyn Fn(Vec<TrayIcon>) + Send + 'static>;

/// Windows' virtual desktops: their names (None: Windows' default
/// "Desktop N") in order, and which one is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VirtualDesktops {
    pub names: Vec<Option<String>>,
    pub current: usize,
}

/// Windows' own shortcuts the dock triggers (the documented way to reach
/// what has no public API: search, Run, desktops).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemShortcut {
    /// Win
    StartMenu,
    /// Win+S
    Search,
    /// Win+R
    Run,
    /// Win+D
    ShowDesktop,
    /// Win+Tab
    TaskView,
    /// Ctrl+Win+D
    NewDesktop,
    /// Ctrl+Win+F4: closes the current desktop, its windows go to the one before.
    CloseDesktop,
    /// Ctrl+Win+Left
    PreviousDesktop,
    /// Ctrl+Win+Right
    NextDesktop,
}

/// Called with the index of the watched folder where something changed.
pub type FolderChangeHandler = Box<dyn Fn(usize) + Send + 'static>;

/// Keys reported by the system keyboard hook (only those features react to).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HookKey {
    /// A letter key, as a lowercase ASCII letter (whatever the layout prints on it).
    Letter(char),
    Space,
    Left,
    Right,
    Escape,
    Shift,
    Control,
    /// Alt, and AltGr (which Windows reports as Ctrl+Alt).
    Alt,
    Windows,
    /// The keyboard's volume keys (often Fn + a key on laptops).
    VolumeUp,
    VolumeDown,
    VolumeMute,
    Other,
}

/// Modifier keys physically held, as Windows itself knows them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PressedModifiers {
    pub shift: bool,
    pub control: bool,
    pub alt: bool,
    pub windows: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HookEvent {
    pub key: HookKey,
    pub down: bool,
}

/// A key event as the system keyboard hook sees it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeyStroke {
    pub event: HookEvent,
    /// The system's own code for the key (tells the left and right ones apart).
    pub code: u32,
    /// The key was held before this event: a press is then its auto-repeat.
    pub already_down: bool,
    /// Typed by a program, not by the keyboard.
    pub simulated: bool,
}

/// What becomes of a key once a handler has seen it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum KeyVerdict {
    Pass,
    /// Passes, with a key that does not exist typed around it: Windows then
    /// takes the Windows key held or released for a shortcut, and opens no
    /// Start menu.
    PassMasked,
    /// Never reaches applications.
    Swallow,
}

/// Windows stores colors as 0xAABBGGRR; the web layer wants "#rrggbb".
pub fn abgr_to_hex(abgr: u32) -> String {
    let red = abgr & 0xff;
    let green = (abgr >> 8) & 0xff;
    let blue = (abgr >> 16) & 0xff;
    format!("#{red:02x}{green:02x}{blue:02x}")
}

#[cfg(windows)]
mod win32;
#[cfg(windows)]
pub use win32::*;

#[cfg(not(windows))]
mod unsupported;
#[cfg(not(windows))]
pub use unsupported::*;

#[cfg(test)]
mod tests {
    use super::abgr_to_hex;

    #[test]
    fn converts_windows_color_order() {
        assert_eq!(abgr_to_hex(0xff_d4_78_00), "#0078d4");
    }
}
