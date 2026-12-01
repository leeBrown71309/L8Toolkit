//! What the Start panel shows about the PC and its user: the display name,
//! the battery, how much memory is in use and how long Windows has been on.
//! Each is one cheap system call, read when the panel opens.

use std::sync::OnceLock;

use windows::core::PWSTR;
use windows::Win32::Security::Authentication::Identity::{GetUserNameExW, NameDisplay};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::SystemInformation::{GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX};

use crate::platform::BatteryStatus;

/// `BatteryFlag`: no system battery (a desktop PC).
const NO_SYSTEM_BATTERY: u8 = 128;
/// `BatteryFlag` / `BatteryLifePercent`: Windows does not know.
const UNKNOWN_BATTERY: u8 = 255;
/// `ACLineStatus`: on mains power.
const AC_ONLINE: u8 = 1;

/// Read once: on a PC joined to a domain, Windows may ask the domain
/// controller, which can take a while (and the name does not change).
static DISPLAY_NAME: OnceLock<Option<String>> = OnceLock::new();

/// "Lee Brown" rather than the account's short name, when Windows knows it.
pub fn user_display_name() -> Option<String> {
    DISPLAY_NAME.get_or_init(read_user_display_name).clone()
}

fn read_user_display_name() -> Option<String> {
    let mut buffer = [0u16; 256];
    let mut size = buffer.len() as u32;
    // SAFETY: writes at most `size` units into the local buffer.
    let found = unsafe { GetUserNameExW(NameDisplay, Some(PWSTR(buffer.as_mut_ptr())), &mut size) };
    let name = found.then(|| String::from_utf16_lossy(&buffer[..size as usize])).filter(|name| !name.trim().is_empty());
    name.or_else(|| std::env::var("USERNAME").ok())
}

/// The battery's charge, or None on a PC without one.
pub fn battery_status() -> Option<BatteryStatus> {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: fills the local struct.
    unsafe { GetSystemPowerStatus(&mut status) }.ok()?;
    let no_battery = status.BatteryFlag == UNKNOWN_BATTERY || status.BatteryFlag & NO_SYSTEM_BATTERY != 0;
    if no_battery || status.BatteryLifePercent == UNKNOWN_BATTERY {
        return None;
    }
    Some(BatteryStatus { percent: status.BatteryLifePercent.min(100), charging: status.ACLineStatus == AC_ONLINE })
}

/// Share of the physical memory in use, 0 to 100.
pub fn memory_load() -> Option<u8> {
    let mut status = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY: fills the local struct, whose size is set as required.
    unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
    u8::try_from(status.dwMemoryLoad.min(100)).ok()
}

/// Milliseconds since Windows started.
pub fn uptime_ms() -> u64 {
    // SAFETY: no arguments, no side effects.
    unsafe { GetTickCount64() }
}
