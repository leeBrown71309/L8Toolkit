//! Windows' "do not disturb", through the Quiet Hours service the taskbar's
//! bell uses. The interface is not documented (no header or SDK entry), but
//! it is a stable COM service present since Windows 10; the registry value
//! older tools wrote is no longer read by Windows 11.
//!
//! The service keeps one selected profile: "Unrestricted" lets every banner
//! through, "PriorityOnly" is do not disturb, "AlarmsOnly" an even stricter one.

use windows::core::{interface, IUnknown, IUnknown_Vtbl, GUID, HRESULT, HSTRING, PCWSTR, PWSTR};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_LOCAL_SERVER};

use super::com::{enter_com, take_com_string};

const CLSID_QUIET_HOURS_SETTINGS: GUID = GUID::from_u128(0xf53321fa_34f8_4b7f_b9a3_361877cb94cf);
const UNRESTRICTED: &str = "Microsoft.QuietHoursProfile.Unrestricted";
const PRIORITY_ONLY: &str = "Microsoft.QuietHoursProfile.PriorityOnly";

#[interface("6bff4732-81ec-4ffb-ae67-b6c1bc29631f")]
unsafe trait IQuietHoursSettings: IUnknown {
    fn get_user_selected_profile(&self, profile: *mut PWSTR) -> HRESULT;
    fn put_user_selected_profile(&self, profile: PCWSTR) -> HRESULT;
}

fn describe(error: windows::core::Error) -> String {
    error.message().to_string()
}

fn service() -> Result<IQuietHoursSettings, String> {
    // SAFETY: plain activation of a registered local server.
    unsafe { CoCreateInstance(&CLSID_QUIET_HOURS_SETTINGS, None::<&IUnknown>, CLSCTX_LOCAL_SERVER) }
        .map_err(|error| format!("Cannot reach Windows' do not disturb service: {}", describe(error)))
}

/// On whenever a profile other than "Unrestricted" holds the banners back.
pub fn do_not_disturb() -> Option<bool> {
    let _com = enter_com();
    let service = service().ok()?;
    let mut profile = PWSTR::null();
    // SAFETY: the service writes a CoTaskMem string, freed by `take_com_string`.
    unsafe { service.get_user_selected_profile(&mut profile) }.ok().ok()?;
    let profile = take_com_string(profile);
    Some(!profile.is_empty() && profile != UNRESTRICTED)
}

pub fn set_do_not_disturb(on: bool) -> Result<(), String> {
    let _com = enter_com();
    let service = service()?;
    let profile = HSTRING::from(if on { PRIORITY_ONLY } else { UNRESTRICTED });
    // SAFETY: the string outlives the call and is NUL-terminated.
    unsafe { service.put_user_selected_profile(PCWSTR(profile.as_ptr())) }
        .ok()
        .map_err(|error| format!("Windows refused to switch do not disturb: {}", describe(error)))
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "reads the real Windows service"]
    fn reads_the_current_profile() {
        println!("do not disturb: {:?}", super::do_not_disturb());
        assert!(super::do_not_disturb().is_some());
    }
}
