//! Screens: which ones are connected, and their settings.
//!
//! - External monitors are driven over DDC/CI (the protocol behind their own
//!   on-screen menu), through the Monitor Configuration API (dxva2).
//! - A laptop's built-in panel has no DDC/CI: its brightness goes through
//!   WMI (`WmiMonitorBrightness`), like the Windows brightness slider.
//!
//! DDC/CI calls are slow (tens of milliseconds) and must stay off the UI
//! thread. Monitors are looked up by their GDI name (`\\.\DISPLAY1`) for
//! every call, so a plugged or unplugged screen never leaves a stale handle.

use std::mem::size_of;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use windows::core::{w, BSTR, PCWSTR};
use windows::Win32::Devices::Display::{
    CapabilitiesRequestAndCapabilitiesReply, DestroyPhysicalMonitors, DisplayConfigGetDeviceInfo,
    GetCapabilitiesStringLength, GetDisplayConfigBufferSizes, GetNumberOfPhysicalMonitorsFromHMONITOR,
    GetPhysicalMonitorsFromHMONITOR, GetVCPFeatureAndVCPFeatureReply, QueryDisplayConfig, SetVCPFeature,
    DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
    DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED, DISPLAYCONFIG_PATH_INFO,
    DISPLAYCONFIG_SOURCE_DEVICE_NAME, DISPLAYCONFIG_TARGET_DEVICE_NAME, PHYSICAL_MONITOR, QDC_ONLY_ACTIVE_PATHS,
};
use windows::Win32::Foundation::{ERROR_SUCCESS, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW};
use windows::Win32::System::Com::{
    CoCreateInstance, CoSetProxyBlanket, CLSCTX_INPROC_SERVER, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL,
    RPC_C_IMP_LEVEL_IMPERSONATE,
};
use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::{
    IEnumWbemClassObject, IWbemClassObject, IWbemLocator, IWbemServices, WbemLocator, WBEM_FLAG_FORWARD_ONLY,
    WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_INFINITE,
};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, HWND_BROADCAST, SC_MONITORPOWER, WM_SYSCOMMAND};

use super::com::enter_com;
use crate::platform::DisplayInfo;

/// `MONITORINFOF_PRIMARY`.
const PRIMARY_MONITOR_FLAG: u32 = 1;
/// `SC_MONITORPOWER` argument: the screens go to sleep.
const MONITOR_POWER_OFF: isize = 2;
/// Longest DDC/CI capabilities string a monitor may report.
const MAX_CAPABILITIES_CHARS: u32 = 16 * 1024;
/// How often the brightness watch looks whether it must stop, in ms.
const WATCH_POLL_MS: i32 = 1000;
/// A change L8 made itself is not reported when it comes back this soon.
const OWN_CHANGE_ECHO: Duration = Duration::from_millis(1500);

/// When L8 itself last changed the built-in panel's brightness.
static OWN_CHANGE_AT: Mutex<Option<Instant>> = Mutex::new(None);

/// The screens in use, with their real names (from the EDID) and which one is
/// built in. Cheap: no DDC/CI traffic.
pub fn list_displays() -> Result<Vec<DisplayInfo>, String> {
    let primary_names = primary_gdi_names();
    let mut paths: Vec<DISPLAYCONFIG_PATH_INFO>;
    let mut modes: Vec<DISPLAYCONFIG_MODE_INFO>;
    // SAFETY: buffers are sized by GetDisplayConfigBufferSizes and shrunk to what Windows wrote.
    unsafe {
        let (mut path_count, mut mode_count) = (0u32, 0u32);
        let status = GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count);
        if status != ERROR_SUCCESS {
            return Err(format!("Cannot size the display configuration ({})", status.0));
        }
        paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
        modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
        let status = QueryDisplayConfig(
            QDC_ONLY_ACTIVE_PATHS,
            &mut path_count,
            paths.as_mut_ptr(),
            &mut mode_count,
            modes.as_mut_ptr(),
            None,
        );
        if status != ERROR_SUCCESS {
            return Err(format!("Cannot read the display configuration ({})", status.0));
        }
        paths.truncate(path_count as usize);
    }

    let mut displays = Vec::new();
    for path in &paths {
        let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
            header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
                size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
                adapterId: path.sourceInfo.adapterId,
                id: path.sourceInfo.id,
            },
            ..Default::default()
        };
        let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME {
            header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
                size: size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32,
                adapterId: path.targetInfo.adapterId,
                id: path.targetInfo.id,
            },
            ..Default::default()
        };
        // SAFETY: each packet starts with a header describing its own type and size.
        let ok = unsafe {
            DisplayConfigGetDeviceInfo(&mut source.header) == 0 && DisplayConfigGetDeviceInfo(&mut target.header) == 0
        };
        if !ok {
            continue;
        }
        let gdi_name = wide_to_string(&source.viewGdiDeviceName);
        let device_path = wide_to_string(&target.monitorDevicePath);
        let technology = target.outputTechnology;
        let internal = technology == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL
            || technology == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED
            || technology == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED;
        displays.push(DisplayInfo {
            id: if device_path.is_empty() { gdi_name.clone() } else { device_path },
            primary: primary_names.contains(&gdi_name),
            gdi_name,
            name: wide_to_string(&target.monitorFriendlyDeviceName),
            internal,
        });
    }
    Ok(displays)
}

fn wide_to_string(wide: &[u16]) -> String {
    let length = wide.iter().position(|&unit| unit == 0).unwrap_or(wide.len());
    String::from_utf16_lossy(&wide[..length])
}

/// Every monitor handle with its GDI name, and whether it is the primary one.
fn monitors() -> Vec<(HMONITOR, String, bool)> {
    unsafe extern "system" fn collect(
        monitor: HMONITOR,
        _dc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> windows::core::BOOL {
        // SAFETY: `data` points at the Vec owned by `monitors` for the duration of the enumeration.
        let found = unsafe { &mut *(data.0 as *mut Vec<(HMONITOR, String, bool)>) };
        let mut info = MONITORINFOEXW {
            monitorInfo: MONITORINFO { cbSize: size_of::<MONITORINFOEXW>() as u32, ..Default::default() },
            ..Default::default()
        };
        // SAFETY: `info` is a MONITORINFOEXW whose cbSize says so.
        if unsafe { GetMonitorInfoW(monitor, &mut info.monitorInfo) }.as_bool() {
            found.push((monitor, wide_to_string(&info.szDevice), info.monitorInfo.dwFlags & PRIMARY_MONITOR_FLAG != 0));
        }
        true.into()
    }
    let mut found: Vec<(HMONITOR, String, bool)> = Vec::new();
    // SAFETY: the callback only writes into `found`, alive until EnumDisplayMonitors returns.
    let _ = unsafe { EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut found as *mut _ as isize)) };
    found
}

fn primary_gdi_names() -> Vec<String> {
    monitors().into_iter().filter(|(_, _, primary)| *primary).map(|(_, name, _)| name).collect()
}

/// Runs `action` with the DDC/CI handle of the monitor shown as `gdi_name`.
fn with_physical_monitor<T>(
    gdi_name: &str,
    action: impl FnOnce(PHYSICAL_MONITOR) -> Result<T, String>,
) -> Result<T, String> {
    let monitor = monitors()
        .into_iter()
        .find(|(_, name, _)| name.eq_ignore_ascii_case(gdi_name))
        .map(|(handle, _, _)| handle)
        .ok_or_else(|| format!("{gdi_name} is not connected anymore"))?;
    let mut count = 0u32;
    // SAFETY: plain query on a monitor handle Windows just gave us.
    unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count) }
        .map_err(|error| format!("No DDC/CI handle for {gdi_name}: {error}"))?;
    if count == 0 {
        return Err(format!("No DDC/CI handle for {gdi_name}"));
    }
    let mut physical = vec![PHYSICAL_MONITOR::default(); count as usize];
    // SAFETY: the array is sized by the count above; handles are destroyed below.
    unsafe { GetPhysicalMonitorsFromHMONITOR(monitor, &mut physical) }
        .map_err(|error| format!("Cannot open {gdi_name} for DDC/CI: {error}"))?;
    // Mirrored screens share a GDI name: the first physical monitor is used.
    let result = action(physical[0]);
    // SAFETY: releases the handles opened above, once.
    let _ = unsafe { DestroyPhysicalMonitors(&physical) };
    result
}

/// The monitor's DDC/CI capabilities string ("(prot(monitor)...vcp(10 12 ...))").
/// Slow (up to a few seconds) and the riskiest call: some monitor and driver
/// pairs misbehave when probed.
pub fn ddc_capabilities(gdi_name: &str) -> Result<String, String> {
    with_physical_monitor(gdi_name, |monitor| {
        let mut length = 0u32;
        // SAFETY: plain DDC/CI calls on an open physical monitor; the buffer is sized by the first one.
        unsafe {
            if GetCapabilitiesStringLength(monitor.hPhysicalMonitor, &mut length) == 0 || length == 0 {
                return Err("The monitor does not report its DDC/CI capabilities".to_string());
            }
            let mut buffer = vec![0u8; length.min(MAX_CAPABILITIES_CHARS) as usize];
            if CapabilitiesRequestAndCapabilitiesReply(monitor.hPhysicalMonitor, &mut buffer) == 0 {
                return Err("The monitor did not answer the DDC/CI capabilities request".to_string());
            }
            let end = buffer.iter().position(|&byte| byte == 0).unwrap_or(buffer.len());
            Ok(String::from_utf8_lossy(&buffer[..end]).into_owned())
        }
    })
}

/// Reads a DDC/CI (VCP) setting: its current and maximum values.
pub fn ddc_get(gdi_name: &str, code: u8) -> Result<(u32, u32), String> {
    with_physical_monitor(gdi_name, |monitor| {
        let (mut current, mut maximum) = (0u32, 0u32);
        // SAFETY: plain DDC/CI read on an open physical monitor.
        let ok = unsafe {
            GetVCPFeatureAndVCPFeatureReply(monitor.hPhysicalMonitor, code, None, &mut current, Some(&mut maximum))
        };
        if ok == 0 {
            return Err(format!("The monitor did not answer for setting {code:#04x}"));
        }
        Ok((current, maximum))
    })
}

/// Writes a DDC/CI (VCP) setting.
pub fn ddc_set(gdi_name: &str, code: u8, value: u32) -> Result<(), String> {
    with_physical_monitor(gdi_name, |monitor| {
        // SAFETY: plain DDC/CI write on an open physical monitor.
        if unsafe { SetVCPFeature(monitor.hPhysicalMonitor, code, value) } == 0 {
            return Err(format!("The monitor refused setting {code:#04x}"));
        }
        Ok(())
    })
}

/// WMI connection to `root\WMI`, where the built-in panel's brightness lives.
fn wmi_services() -> Result<IWbemServices, String> {
    // SAFETY: COM calls on a thread that entered an apartment (the caller's).
    unsafe {
        let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)
            .map_err(|error| format!("WMI is unavailable: {error}"))?;
        let services = locator
            .ConnectServer(&BSTR::from("ROOT\\WMI"), &BSTR::new(), &BSTR::new(), &BSTR::new(), 0, &BSTR::new(), None)
            .map_err(|error| format!("Cannot open the WMI namespace: {error}"))?;
        CoSetProxyBlanket(
            &services,
            RPC_C_AUTHN_WINNT,
            RPC_C_AUTHZ_NONE,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_CALL,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )
        .map_err(|error| format!("Cannot set the WMI security: {error}"))?;
        Ok(services)
    }
}

fn wmi_first(services: &IWbemServices, query: &str) -> Result<Option<IWbemClassObject>, String> {
    // SAFETY: COM calls on WMI objects owned by this function.
    unsafe {
        let results: IEnumWbemClassObject = services
            .ExecQuery(
                &BSTR::from("WQL"),
                &BSTR::from(query),
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None,
            )
            .map_err(|error| format!("WMI query failed: {error}"))?;
        let mut row = [None];
        let mut returned = 0u32;
        let _ = results.Next(WBEM_INFINITE, &mut row, &mut returned);
        Ok(if returned == 0 { None } else { row[0].take() })
    }
}

/// Brightness of the built-in panel in percent, `None` without one.
pub fn internal_brightness() -> Result<Option<u8>, String> {
    let _apartment = enter_com();
    let services = wmi_services()?;
    let Some(row) = wmi_first(&services, "SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active = TRUE")?
    else {
        return Ok(None);
    };
    let mut value = VARIANT::default();
    // SAFETY: reads one property into a VARIANT we own.
    unsafe { row.Get(w!("CurrentBrightness"), 0, &mut value, None, None) }
        .map_err(|error| format!("Cannot read the brightness: {error}"))?;
    let percent = u32::try_from(&value).map_err(|error| format!("Unexpected brightness value: {error}"))?;
    Ok(Some(percent.min(100) as u8))
}

/// Sets the built-in panel's brightness (percent), like the Windows slider.
pub fn set_internal_brightness(percent: u8) -> Result<(), String> {
    *OWN_CHANGE_AT.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
    let _apartment = enter_com();
    let services = wmi_services()?;
    let instance = wmi_first(&services, "SELECT * FROM WmiMonitorBrightnessMethods WHERE Active = TRUE")?
        .ok_or("No built-in screen accepts brightness changes")?;
    // SAFETY: COM calls on WMI objects owned by this function.
    unsafe {
        let mut path = VARIANT::default();
        instance.Get(w!("__PATH"), 0, &mut path, None, None).map_err(|error| format!("WMI: {error}"))?;
        let path = BSTR::try_from(&path).map_err(|error| format!("WMI: {error}"))?;

        let mut class = None;
        services
            .GetObject(&BSTR::from("WmiMonitorBrightnessMethods"), Default::default(), None, Some(&mut class), None)
            .map_err(|error| format!("WMI: {error}"))?;
        let class: IWbemClassObject = class.ok_or("WMI: no brightness methods")?;
        let mut signature = None;
        let mut unused = None;
        class
            .GetMethod(w!("WmiSetBrightness"), 0, &mut signature, &mut unused)
            .map_err(|error| format!("WMI: {error}"))?;
        let parameters =
            signature.ok_or("WMI: no WmiSetBrightness")?.SpawnInstance(0).map_err(|error| format!("WMI: {error}"))?;
        parameters.Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0).map_err(|error| format!("WMI: {error}"))?;
        parameters
            .Put(w!("Brightness"), 0, &VARIANT::from(percent.min(100)), 0)
            .map_err(|error| format!("WMI: {error}"))?;
        services
            .ExecMethod(&path, &BSTR::from("WmiSetBrightness"), Default::default(), None, &parameters, None, None)
            .map_err(|error| format!("Cannot change the brightness: {error}"))?;
    }
    Ok(())
}

/// Follows the built-in panel's brightness, however it changes (the keyboard's
/// keys, Windows' slider, the light sensor), until dropped. Changes L8 made
/// itself are left out.
pub struct BrightnessWatch {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for BrightnessWatch {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// `changed` gets the new brightness in percent. Fails without a built-in panel.
pub fn watch_brightness(changed: Box<dyn Fn(u8) + Send>) -> Result<BrightnessWatch, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let stopping = Arc::clone(&stop);
    let (ready, started) = mpsc::channel::<Result<(), String>>();
    let thread = thread::Builder::new()
        .name("brightness-watch".into())
        .spawn(move || {
            let _apartment = enter_com();
            let events = wmi_services().and_then(|services| {
                // SAFETY: a COM call on the services this thread just opened.
                unsafe {
                    services.ExecNotificationQuery(
                        &BSTR::from("WQL"),
                        &BSTR::from("SELECT * FROM WmiMonitorBrightnessEvent"),
                        WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                        None,
                    )
                }
                .map_err(|error| format!("Cannot follow the brightness: {error}"))
            });
            let events: IEnumWbemClassObject = match events {
                Ok(events) => events,
                Err(error) => {
                    let _ = ready.send(Err(error));
                    return;
                }
            };
            let _ = ready.send(Ok(()));
            while !stopping.load(Ordering::SeqCst) {
                let mut row = [None];
                let mut returned = 0u32;
                // SAFETY: waits for one event at most, into a slot we own.
                let _ = unsafe { events.Next(WATCH_POLL_MS, &mut row, &mut returned) };
                let Some(event) = row[0].take().filter(|_| returned > 0) else { continue };
                let own = OWN_CHANGE_AT
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .is_some_and(|at| at.elapsed() < OWN_CHANGE_ECHO);
                if own {
                    continue;
                }
                let mut value = VARIANT::default();
                // SAFETY: reads one property into a VARIANT we own.
                if unsafe { event.Get(w!("Brightness"), 0, &mut value, None, None) }.is_ok() {
                    if let Ok(percent) = u32::try_from(&value) {
                        changed(percent.min(100) as u8);
                    }
                }
            }
        })
        .map_err(|error| format!("Cannot start the brightness watch: {error}"))?;
    match started.recv() {
        Ok(Ok(())) => Ok(BrightnessWatch { stop, thread: Some(thread) }),
        Ok(Err(error)) => {
            let _ = thread.join();
            Err(error)
        }
        Err(_) => Err("The brightness watch stopped unexpectedly".to_string()),
    }
}

/// Puts every screen to sleep; any key or mouse move wakes them.
pub fn turn_off_displays() -> Result<(), String> {
    // SAFETY: a standard broadcast message, posted (never waits on other apps).
    unsafe {
        PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(MONITOR_POWER_OFF))
    }
    .map_err(|error| format!("Cannot turn the screens off: {error}"))
}
