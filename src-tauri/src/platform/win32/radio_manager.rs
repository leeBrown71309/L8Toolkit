//! Airplane mode, through the Radio Management service (RmSvc) behind the
//! quick settings' button. Switching each radio off one by one is not airplane
//! mode: Windows keeps a system-wide radio state of its own, which this sets.
//!
//! The COM interface is not documented; its layout is the one community tools
//! have relied on since Windows 10. Only the methods used here matter, but the
//! slots before them must stay in order.

use std::ffi::c_void;

use windows::core::{interface, IUnknown, IUnknown_Vtbl, GUID, HRESULT};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_LOCAL_SERVER};

use super::com::enter_com;

const CLSID_RADIO_MANAGEMENT_API: GUID = GUID::from_u128(0x581333f6_28db_41be_bc7a_ff201f12f3f6);

#[interface("db3afbfb-08e6-46c6-aa70-bf9a34c30ab7")]
unsafe trait IRadioManager: IUnknown {
    fn is_rm_supported(&self, state: *mut u32) -> HRESULT;
    fn get_ui_radio_instances(&self, instances: *mut *mut c_void) -> HRESULT;
    /// `radios_on` is 0 while airplane mode is on.
    fn get_system_radio_state(&self, radios_on: *mut i32, policy_on: *mut i32, state: *mut i32) -> HRESULT;
    fn set_system_radio_state(&self, radios_on: i32) -> HRESULT;
    fn refresh(&self) -> HRESULT;
    fn on_hardware_slider_change(&self, first: i32, second: i32) -> HRESULT;
}

fn describe(error: windows::core::Error) -> String {
    error.message().to_string()
}

fn manager() -> Result<IRadioManager, String> {
    // SAFETY: plain activation of a registered local server.
    unsafe { CoCreateInstance(&CLSID_RADIO_MANAGEMENT_API, None::<&IUnknown>, CLSCTX_LOCAL_SERVER) }
        .map_err(|error| format!("Cannot reach Windows' radio manager: {}", describe(error)))
}

/// `None` on a PC without radio management (no radio at all).
pub fn airplane_mode() -> Option<bool> {
    let _com = enter_com();
    let manager = manager().ok()?;
    let (mut radios_on, mut policy_on, mut state) = (0i32, 0i32, 0i32);
    // SAFETY: the three outputs are locals.
    unsafe { manager.get_system_radio_state(&mut radios_on, &mut policy_on, &mut state) }.ok().ok()?;
    Some(radios_on == 0)
}

pub fn set_airplane_mode(on: bool) -> Result<(), String> {
    let _com = enter_com();
    let manager = manager()?;
    // SAFETY: a plain value argument.
    unsafe { manager.set_system_radio_state(i32::from(!on)) }
        .ok()
        .map_err(|error| format!("Windows refused to switch airplane mode: {}", describe(error)))
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "reads the real Windows service"]
    fn reads_the_system_radio_state() {
        println!("airplane mode: {:?}", super::airplane_mode());
        assert!(super::airplane_mode().is_some());
    }
}
