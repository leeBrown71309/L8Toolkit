//! The power state shown by the status area: battery, mains, battery saver
//! and Windows' power mode (Settings › System › Power › Power mode).
//!
//! The power mode is an "overlay" on the active power plan. Its two functions
//! live in powrprof.dll without being in the SDK metadata, so they are looked
//! up once at run time; Windows' own quick settings use the same pair.

use std::sync::OnceLock;

use windows::core::{s, w, GUID};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

use crate::platform::{BatteryDetails, PowerMode, PowerStatus};

/// `BatteryFlag`: no system battery (a desktop PC).
const NO_SYSTEM_BATTERY: u8 = 128;
/// `BatteryFlag`: charging.
const CHARGING: u8 = 8;
/// `BatteryFlag` / `BatteryLifePercent`: Windows does not know.
const UNKNOWN: u8 = 255;
/// `ACLineStatus`: on mains power.
const AC_ONLINE: u8 = 1;
/// `SystemStatusFlag`: battery saver is on.
const SAVER_ON: u8 = 1;
/// `BatteryLifeTime`: Windows has no estimate (on mains, or still measuring).
const UNKNOWN_LIFETIME: u32 = u32::MAX;

/// The overlays behind Windows 11's three power modes.
const BEST_EFFICIENCY: GUID = GUID::from_u128(0x961cc777_2547_4f9d_8174_7d86181b8a7a);
const BALANCED: GUID = GUID::zeroed();
const BEST_PERFORMANCE: GUID = GUID::from_u128(0xded574b5_45a0_4f42_8737_46345c09c238);
/// Windows 10's "better battery" step (its "better performance" is Balanced).
const BETTER_BATTERY: GUID = GUID::from_u128(0x3af9b8d9_7c97_431d_ad78_34a8bfea439f);

type GetOverlayFn = unsafe extern "system" fn(*mut GUID) -> u32;
type SetOverlayFn = unsafe extern "system" fn(GUID) -> u32;

struct OverlayApi {
    get: GetOverlayFn,
    set: SetOverlayFn,
}

fn overlay_api() -> Option<&'static OverlayApi> {
    static API: OnceLock<Option<OverlayApi>> = OnceLock::new();
    API.get_or_init(|| {
        // SAFETY: powrprof.dll is a system library; it stays loaded for the
        // process's life (never freed), so the function pointers stay valid.
        unsafe {
            let library = LoadLibraryW(w!("powrprof.dll")).ok()?;
            let get = GetProcAddress(library, s!("PowerGetEffectiveOverlayScheme"))?;
            let set = GetProcAddress(library, s!("PowerSetActiveOverlayScheme"))?;
            Some(OverlayApi {
                get: std::mem::transmute::<unsafe extern "system" fn() -> isize, GetOverlayFn>(get),
                set: std::mem::transmute::<unsafe extern "system" fn() -> isize, SetOverlayFn>(set),
            })
        }
    })
    .as_ref()
}

fn mode_from_overlay(overlay: GUID) -> PowerMode {
    if overlay == BEST_EFFICIENCY || overlay == BETTER_BATTERY {
        PowerMode::Efficiency
    } else if overlay == BEST_PERFORMANCE {
        PowerMode::Performance
    } else {
        PowerMode::Balanced
    }
}

fn overlay_of(mode: PowerMode) -> GUID {
    match mode {
        PowerMode::Efficiency => BEST_EFFICIENCY,
        PowerMode::Balanced => BALANCED,
        PowerMode::Performance => BEST_PERFORMANCE,
    }
}

/// Windows' power mode, or None where it has none (some desktop plans).
fn power_mode() -> Option<PowerMode> {
    let api = overlay_api()?;
    let mut overlay = GUID::zeroed();
    // SAFETY: writes one GUID into the local.
    let status = unsafe { (api.get)(&mut overlay) };
    (status == 0).then(|| mode_from_overlay(overlay))
}

/// Changes Windows' power mode, as its quick settings do.
pub fn set_power_mode(mode: PowerMode) -> Result<(), String> {
    let api = overlay_api().ok_or("This version of Windows has no power modes")?;
    // SAFETY: takes the GUID by value, no pointers.
    let status = unsafe { (api.set)(overlay_of(mode)) };
    if status == 0 {
        Ok(())
    } else {
        Err(format!("Windows refused the power mode (error {status})"))
    }
}

/// The whole power state; one cheap system call plus one for the mode.
pub fn power_status() -> Option<PowerStatus> {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: fills the local struct.
    unsafe { GetSystemPowerStatus(&mut status) }.ok()?;
    let has_battery = status.BatteryFlag != UNKNOWN
        && status.BatteryFlag & NO_SYSTEM_BATTERY == 0
        && status.BatteryLifePercent != UNKNOWN;
    let battery = has_battery.then(|| BatteryDetails {
        percent: status.BatteryLifePercent.min(100),
        charging: status.BatteryFlag & CHARGING != 0,
        seconds_left: (status.BatteryLifeTime != UNKNOWN_LIFETIME).then_some(status.BatteryLifeTime),
    });
    Some(PowerStatus {
        battery,
        on_mains: status.ACLineStatus == AC_ONLINE,
        saver_on: status.SystemStatusFlag == SAVER_ON,
        mode: power_mode(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlays_map_to_the_three_modes() {
        assert_eq!(mode_from_overlay(BEST_EFFICIENCY), PowerMode::Efficiency);
        assert_eq!(mode_from_overlay(BETTER_BATTERY), PowerMode::Efficiency);
        assert_eq!(mode_from_overlay(BALANCED), PowerMode::Balanced);
        for mode in [PowerMode::Efficiency, PowerMode::Balanced, PowerMode::Performance] {
            assert_eq!(mode_from_overlay(overlay_of(mode)), mode);
        }
    }
}
