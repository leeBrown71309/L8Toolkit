//! The switches of Windows' quick settings that the status area can offer:
//! airplane mode, do not disturb, the keyboard layout, VPN connections, the
//! mobile hotspot, and the Win+P screen modes. Night light is L8's own tint
//! (`screen_tint`): Windows' one cannot be switched by an app.
//!
//! Reads are cheap system calls, made only for the items the user put on the
//! pill.

use std::os::windows::process::CommandExt;
use std::process::Command;

use windows::core::PCWSTR;
use windows::Networking::Connectivity::NetworkInformation;
use windows::Networking::NetworkOperators::{
    NetworkOperatorTetheringManager, TetheringOperationStatus, TetheringOperationalState,
};
use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS, LPARAM, WPARAM};
use windows::Win32::Globalization::{GetLocaleInfoEx, LCIDToLocaleName};
use windows::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
    GAA_FLAG_SKIP_UNICAST, IF_TYPE_PPP, IF_TYPE_TUNNEL, IP_ADAPTER_ADDRESSES_LH,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyboardLayout, GetKeyboardLayoutList, HKL};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, PostMessageW, WM_INPUTLANGCHANGEREQUEST,
};

use super::{quiet_hours, radio_manager};
use crate::platform::{KeyboardLayout, ProjectionMode, QuickSettings, QuickWanted, VpnConnection};

pub use quiet_hours::set_do_not_disturb;
pub use radio_manager::set_airplane_mode;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const LOCALE_SLOCALIZEDDISPLAYNAME: u32 = 0x0000_0002;
const LOCALE_SISO639LANGNAME: u32 = 0x0000_0059;
const LOCALE_NAME_MAX_LENGTH: usize = 85;

/// Words in an adapter's description that make it a VPN tunnel. Windows' own
/// VPN profiles show up as PPP adapters instead, which is checked by type.
const VPN_ADAPTER_WORDS: [&str; 14] = [
    "vpn",
    "wireguard",
    "openvpn",
    "tap-windows",
    "wintun",
    "tunnelbear",
    "nordlynx",
    "tailscale",
    "zerotier",
    "proton",
    "anyconnect",
    "globalprotect",
    "fortinet",
    "netbird",
];
/// Adapters that match a VPN word but are not one.
const NOT_VPN_WORDS: [&str; 3] = ["hyper-v", "bluetooth", "loopback"];

fn describe(error: windows::core::Error) -> String {
    error.message().to_string()
}

/// Reads what the user asked for. Night light is not read here: it is L8's
/// own tint, whose state is a setting.
pub fn quick_settings(wanted: QuickWanted) -> QuickSettings {
    QuickSettings {
        night_light: None,
        night_light_warmth: 0,
        airplane_mode: if wanted.airplane_mode { radio_manager::airplane_mode() } else { None },
        do_not_disturb: wanted.do_not_disturb && quiet_hours::do_not_disturb().unwrap_or(false),
        keyboard: if wanted.keyboard { keyboard_layout() } else { KeyboardLayout::default() },
        vpn: if wanted.vpn { vpn_connections() } else { Vec::new() },
        hotspot: if wanted.hotspot { hotspot() } else { None },
    }
}
// ---- Keyboard layout --------------------------------------------------------

/// The layout of the window the user is typing in, not the status area's.
fn foreground_layout() -> (HKL, windows::Win32::Foundation::HWND) {
    // SAFETY: plain queries about the foreground window.
    unsafe {
        let window = GetForegroundWindow();
        let thread = GetWindowThreadProcessId(window, None);
        (GetKeyboardLayout(thread), window)
    }
}

fn language_id(layout: HKL) -> u32 {
    (layout.0 as usize & 0xFFFF) as u32
}

fn installed_layouts() -> Vec<HKL> {
    // SAFETY: the first call counts, the second fills a buffer of that size.
    unsafe {
        let count = GetKeyboardLayoutList(None);
        if count <= 0 {
            return Vec::new();
        }
        let mut layouts = vec![HKL::default(); count as usize];
        let filled = GetKeyboardLayoutList(Some(&mut layouts));
        layouts.truncate(filled.max(0) as usize);
        layouts
    }
}

fn locale_text(locale_name: &[u16], kind: u32) -> Option<String> {
    let mut buffer = [0u16; 128];
    // SAFETY: both buffers are local; the locale name is NUL-terminated.
    let written = unsafe { GetLocaleInfoEx(PCWSTR(locale_name.as_ptr()), kind, Some(&mut buffer)) };
    if written <= 1 {
        return None;
    }
    Some(String::from_utf16_lossy(&buffer[..(written as usize - 1)]))
}

fn keyboard_layout() -> KeyboardLayout {
    let (layout, _) = foreground_layout();
    let mut name = [0u16; LOCALE_NAME_MAX_LENGTH];
    // SAFETY: writes at most the buffer's length.
    let length = unsafe { LCIDToLocaleName(language_id(layout), Some(&mut name), 0) };
    let count = installed_layouts().len() as u32;
    if length <= 0 {
        return KeyboardLayout { count, ..KeyboardLayout::default() };
    }
    KeyboardLayout {
        code: locale_text(&name, LOCALE_SISO639LANGNAME).map(|code| code.to_uppercase()).unwrap_or_default(),
        name: locale_text(&name, LOCALE_SLOCALIZEDDISPLAYNAME).unwrap_or_default(),
        count,
    }
}

/// Asks the focused window to take the next installed layout, like Win+Space.
pub fn next_keyboard_layout() -> Result<(), String> {
    let layouts = installed_layouts();
    if layouts.len() < 2 {
        return Err("Only one keyboard layout is installed".to_string());
    }
    let (current, window) = foreground_layout();
    let position = layouts.iter().position(|layout| *layout == current).unwrap_or(0);
    let next = layouts[(position + 1) % layouts.len()];
    // SAFETY: a plain message to the foreground window; the layout handle is
    // one Windows just listed.
    unsafe { PostMessageW(Some(window), WM_INPUTLANGCHANGEREQUEST, WPARAM(0), LPARAM(next.0 as isize)) }
        .map_err(describe)
}

// ---- VPN --------------------------------------------------------------------

/// Whether an adapter is a VPN tunnel, from its type and its description.
fn is_vpn_adapter(interface_type: u32, description: &str) -> bool {
    let lowered = description.to_lowercase();
    if NOT_VPN_WORDS.iter().any(|word| lowered.contains(word)) {
        return false;
    }
    interface_type == IF_TYPE_PPP
        || interface_type == IF_TYPE_TUNNEL && !lowered.contains("teredo") && !lowered.contains("isatap")
        || VPN_ADAPTER_WORDS.iter().any(|word| lowered.contains(word))
}

fn vpn_connections() -> Vec<VpnConnection> {
    let flags = GAA_FLAG_SKIP_UNICAST | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size = 16 * 1024u32;
    // u64 elements keep the buffer aligned for the adapter structures.
    let mut buffer: Vec<u64> = Vec::new();
    for _ in 0..3 {
        buffer = vec![0u64; (size as usize).div_ceil(8)];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // SAFETY: the buffer is at least `size` bytes and aligned for the structure.
        let status = unsafe { GetAdaptersAddresses(0, flags, None, Some(first), &mut size) };
        if status == ERROR_SUCCESS.0 {
            return read_vpn_adapters(first);
        }
        if status != ERROR_BUFFER_OVERFLOW.0 {
            log::debug!("Cannot list the network adapters (code {status})");
            return Vec::new();
        }
    }
    drop(buffer);
    Vec::new()
}

fn read_vpn_adapters(first: *const IP_ADAPTER_ADDRESSES_LH) -> Vec<VpnConnection> {
    let mut found: Vec<VpnConnection> = Vec::new();
    let mut current = first;
    // SAFETY: Windows filled a linked list inside the buffer the caller still owns.
    while let Some(adapter) = unsafe { current.as_ref() } {
        current = adapter.Next;
        if adapter.OperStatus != IfOperStatusUp {
            continue;
        }
        let description = unsafe { adapter.Description.to_string() }.unwrap_or_default();
        if !is_vpn_adapter(adapter.IfType, &description) {
            continue;
        }
        let friendly = unsafe { adapter.FriendlyName.to_string() }.unwrap_or_default();
        let name = if friendly.is_empty() { description } else { friendly };
        if !found.iter().any(|connection| connection.name == name) {
            found.push(VpnConnection { name });
        }
    }
    found
}

// ---- Mobile hotspot ---------------------------------------------------------

fn tethering_manager() -> Option<NetworkOperatorTetheringManager> {
    let profile = NetworkInformation::GetInternetConnectionProfile().ok()?;
    NetworkOperatorTetheringManager::CreateFromConnectionProfile(&profile).ok()
}

/// `None` without a connection to share (or a PC that cannot tether).
fn hotspot() -> Option<bool> {
    let manager = tethering_manager()?;
    Some(manager.TetheringOperationalState().ok()? == TetheringOperationalState::On)
}

pub fn set_hotspot(on: bool) -> Result<(), String> {
    let manager = tethering_manager().ok_or("No connection to share")?;
    let result = if on {
        manager.StartTetheringAsync().and_then(|operation| operation.join())
    } else {
        manager.StopTetheringAsync().and_then(|operation| operation.join())
    }
    .map_err(describe)?;
    let status = result.Status().map_err(describe)?;
    if status == TetheringOperationStatus::Success {
        Ok(())
    } else {
        Err(format!("Windows could not switch the hotspot ({status:?})"))
    }
}

// ---- Win+P ------------------------------------------------------------------

/// Windows' own display switcher, the program behind Win+P.
pub fn project_screen(mode: ProjectionMode) -> Result<(), String> {
    let argument = match mode {
        ProjectionMode::PcScreenOnly => "/internal",
        ProjectionMode::Duplicate => "/clone",
        ProjectionMode::Extend => "/extend",
        ProjectionMode::SecondScreenOnly => "/external",
    };
    Command::new("DisplaySwitch.exe")
        .arg(argument)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Cannot switch the screens: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vpn_tunnels_are_recognised_by_description() {
        assert!(is_vpn_adapter(53, "WireGuard Tunnel"));
        assert!(is_vpn_adapter(6, "TAP-Windows Adapter V9 for OpenVPN Connect"));
        assert!(is_vpn_adapter(23, "WAN Miniport (IKEv2)"));
    }

    #[test]
    fn ordinary_adapters_are_not_vpns() {
        assert!(!is_vpn_adapter(71, "MediaTek Wi-Fi 6 MT7921 Wireless LAN Card"));
        assert!(!is_vpn_adapter(6, "Hyper-V Virtual Ethernet Adapter"));
        assert!(!is_vpn_adapter(131, "Teredo Tunneling Pseudo-Interface"));
    }
}
