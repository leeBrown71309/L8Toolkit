//! The network for the status area: how the PC is connected (Wi-Fi, cable,
//! nothing), whether it reaches the internet, the Wi-Fi networks in range,
//! and joining, leaving or switching the Wi-Fi radio.
//!
//! Wi-Fi goes through the WLAN API; the internet check through Windows'
//! Network List Manager (what the taskbar's own icon uses). Since Windows 11
//! 24H2, the WLAN calls that reveal network names fail with "access denied"
//! unless the user lets apps use the location: that state is reported, not
//! treated as an error.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use windows::core::{GUID, PCWSTR};
use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_SUCCESS, HANDLE};
use windows::Win32::NetworkManagement::IpHelper::{ConvertInterfaceGuidToLuid, ConvertInterfaceLuidToAlias};
use windows::Win32::NetworkManagement::Ndis::NET_LUID_LH;
use windows::Win32::NetworkManagement::WiFi::{
    dot11_BSS_type_any, dot11_radio_state_off, dot11_radio_state_on, wlan_connection_mode_profile,
    wlan_interface_state_connected, wlan_intf_opcode_current_connection, wlan_intf_opcode_radio_state, WlanCloseHandle,
    WlanConnect, WlanDisconnect, WlanEnumInterfaces, WlanFreeMemory, WlanGetAvailableNetworkList, WlanOpenHandle,
    WlanQueryInterface, WlanRegisterNotification, WlanScan, WlanSetInterface, DOT11_SSID, L2_NOTIFICATION_DATA,
    WLAN_AVAILABLE_NETWORK, WLAN_AVAILABLE_NETWORK_CONNECTED, WLAN_AVAILABLE_NETWORK_HAS_PROFILE,
    WLAN_AVAILABLE_NETWORK_LIST, WLAN_CONNECTION_ATTRIBUTES, WLAN_CONNECTION_PARAMETERS, WLAN_INTERFACE_INFO,
    WLAN_INTERFACE_INFO_LIST, WLAN_NOTIFICATION_SOURCE_ACM, WLAN_PHY_RADIO_STATE, WLAN_RADIO_STATE,
};
use windows::Win32::Networking::NetworkListManager::{
    INetworkListManager, NetworkListManager, NLM_CONNECTIVITY, NLM_CONNECTIVITY_IPV4_INTERNET,
    NLM_CONNECTIVITY_IPV4_LOCALNETWORK, NLM_CONNECTIVITY_IPV4_SUBNET, NLM_CONNECTIVITY_IPV6_INTERNET,
    NLM_CONNECTIVITY_IPV6_LOCALNETWORK, NLM_CONNECTIVITY_IPV6_SUBNET,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};

use super::com::enter_com;
use crate::platform::{NetworkChangeHandler, NetworkKind, NetworkSnapshot, WifiAdapter, WifiNetwork, WifiScan};

/// The WLAN API version of Windows Vista and later.
const WLAN_CLIENT_VERSION: u32 = 2;
/// Changes nothing announces (a cable plugged in, the internet coming back)
/// are noticed this often; Wi-Fi changes come at once through notifications.
const POLL_INTERVAL: Duration = Duration::from_secs(3);
/// Wi-Fi events come in bursts (associating, authenticating, connected).
const SETTLE: Duration = Duration::from_millis(150);

/// An open WLAN client handle, closed when dropped.
struct WlanClient(HANDLE);

impl WlanClient {
    fn open() -> Option<Self> {
        let mut version = 0u32;
        let mut handle = HANDLE::default();
        // SAFETY: writes the negotiated version and the handle into locals.
        let status = unsafe { WlanOpenHandle(WLAN_CLIENT_VERSION, None, &mut version, &mut handle) };
        // No WLAN service (a desktop without Wi-Fi): simply no Wi-Fi.
        (status == ERROR_SUCCESS.0).then_some(Self(handle))
    }

    /// The Wi-Fi adapters (usually one).
    fn interfaces(&self) -> Vec<WLAN_INTERFACE_INFO> {
        let mut list: *mut WLAN_INTERFACE_INFO_LIST = std::ptr::null_mut();
        // SAFETY: the list is allocated by the API, copied out, then freed.
        unsafe {
            if WlanEnumInterfaces(self.0, None, &mut list) != ERROR_SUCCESS.0 || list.is_null() {
                return Vec::new();
            }
            let count = (*list).dwNumberOfItems as usize;
            let first = std::ptr::addr_of!((*list).InterfaceInfo).cast::<WLAN_INTERFACE_INFO>();
            let interfaces = std::slice::from_raw_parts(first, count).to_vec();
            WlanFreeMemory(list.cast());
            interfaces
        }
    }

    /// Reads one property of an interface and hands it to `read` before freeing it.
    fn query<T, R>(
        &self,
        interface: &GUID,
        opcode: windows::Win32::NetworkManagement::WiFi::WLAN_INTF_OPCODE,
        read: impl FnOnce(&T) -> R,
    ) -> Result<R, u32> {
        let mut size = 0u32;
        let mut data: *mut core::ffi::c_void = std::ptr::null_mut();
        // SAFETY: the API allocates a value of the opcode's type; it is read
        // through a reference while alive, then freed.
        unsafe {
            let status = WlanQueryInterface(self.0, interface, opcode, None, &mut size, &mut data, None);
            if status != ERROR_SUCCESS.0 || data.is_null() || (size as usize) < size_of::<T>() {
                if !data.is_null() {
                    WlanFreeMemory(data);
                }
                return Err(if status == ERROR_SUCCESS.0 { u32::MAX } else { status });
            }
            let result = read(&*(data as *const T));
            WlanFreeMemory(data);
            Ok(result)
        }
    }
}

impl Drop for WlanClient {
    fn drop(&mut self) {
        // SAFETY: closes the handle opened in `open`.
        unsafe { WlanCloseHandle(self.0, None) };
    }
}

fn ssid_text(ssid: &DOT11_SSID) -> String {
    let length = (ssid.uSSIDLength as usize).min(ssid.ucSSID.len());
    String::from_utf8_lossy(&ssid.ucSSID[..length]).into_owned()
}

fn radio_on(client: &WlanClient, interface: &GUID) -> bool {
    client
        .query::<WLAN_RADIO_STATE, _>(interface, wlan_intf_opcode_radio_state, |state| {
            let count = (state.dwNumberOfPhys as usize).min(state.PhyRadioState.len());
            state.PhyRadioState[..count].iter().any(|phy| {
                phy.dot11SoftwareRadioState == dot11_radio_state_on
                    && phy.dot11HardwareRadioState == dot11_radio_state_on
            })
        })
        // Unknown: assume on, the connection state still tells the truth.
        .unwrap_or(true)
}

/// Windows' own view of the connection (cable or Wi-Fi alike).
fn connectivity() -> NLM_CONNECTIVITY {
    // SAFETY: COM is initialised on this thread by the caller.
    unsafe {
        CoCreateInstance::<_, INetworkListManager>(&NetworkListManager, None, CLSCTX_ALL)
            .and_then(|manager| manager.GetConnectivity())
            .unwrap_or_default()
    }
}

fn read_snapshot() -> NetworkSnapshot {
    let flags = connectivity().0;
    let internet = flags & (NLM_CONNECTIVITY_IPV4_INTERNET.0 | NLM_CONNECTIVITY_IPV6_INTERNET.0) != 0;
    let any_network = flags
        & (NLM_CONNECTIVITY_IPV4_SUBNET.0
            | NLM_CONNECTIVITY_IPV4_LOCALNETWORK.0
            | NLM_CONNECTIVITY_IPV4_INTERNET.0
            | NLM_CONNECTIVITY_IPV6_SUBNET.0
            | NLM_CONNECTIVITY_IPV6_LOCALNETWORK.0
            | NLM_CONNECTIVITY_IPV6_INTERNET.0)
        != 0;
    let mut snapshot = NetworkSnapshot { internet, ..NetworkSnapshot::default() };

    if let Some(client) = WlanClient::open() {
        for interface in client.interfaces() {
            let (adapter, blocked) = read_adapter(&client, &interface);
            snapshot.location_blocked |= blocked;
            snapshot.adapters.push(adapter);
        }
    }
    snapshot.wifi_adapter = !snapshot.adapters.is_empty();
    snapshot.wifi_on = snapshot.adapters.iter().any(|adapter| adapter.radio_on);
    if let Some(connected) = snapshot.adapters.iter().find(|adapter| adapter.connected) {
        snapshot.kind = NetworkKind::Wifi;
        snapshot.ssid = connected.ssid.clone();
        snapshot.signal = connected.signal;
    } else if any_network {
        snapshot.kind = NetworkKind::Wired;
    }
    snapshot
}

/// An adapter's id: its interface GUID as 32 hex digits.
fn adapter_id(guid: &GUID) -> String {
    format!("{:032x}", guid.to_u128())
}

/// Windows' name for an adapter's connection ("Wi-Fi 2"), as in its settings.
fn connection_alias(guid: &GUID) -> Option<String> {
    let mut luid = NET_LUID_LH::default();
    let mut alias = [0u16; 257];
    // SAFETY: writes the LUID and the alias into locals sized for them.
    unsafe {
        if ConvertInterfaceGuidToLuid(guid, &mut luid) != ERROR_SUCCESS {
            return None;
        }
        if ConvertInterfaceLuidToAlias(&luid, &mut alias) != ERROR_SUCCESS {
            return None;
        }
    }
    let length = alias.iter().position(|&unit| unit == 0).unwrap_or(alias.len());
    Some(String::from_utf16_lossy(&alias[..length])).filter(|alias| !alias.is_empty())
}

/// One adapter's state; true as second value when Windows hid the network's name.
fn read_adapter(client: &WlanClient, interface: &WLAN_INTERFACE_INFO) -> (WifiAdapter, bool) {
    let guid = interface.InterfaceGuid;
    let length = interface
        .strInterfaceDescription
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(interface.strInterfaceDescription.len());
    let description = String::from_utf16_lossy(&interface.strInterfaceDescription[..length]);
    let connected = interface.isState == wlan_interface_state_connected;
    let mut adapter = WifiAdapter {
        id: adapter_id(&guid),
        name: connection_alias(&guid).unwrap_or_else(|| description.clone()),
        description,
        radio_on: radio_on(client, &guid),
        connected,
        ssid: None,
        signal: None,
    };
    let mut blocked = false;
    if connected {
        match client.query::<WLAN_CONNECTION_ATTRIBUTES, _>(&guid, wlan_intf_opcode_current_connection, |attributes| {
            let association = &attributes.wlanAssociationAttributes;
            (ssid_text(&association.dot11Ssid), association.wlanSignalQuality.min(100) as u8)
        }) {
            Ok((ssid, signal)) => {
                adapter.ssid = Some(ssid).filter(|ssid| !ssid.is_empty());
                adapter.signal = Some(signal);
            }
            Err(status) => blocked = status == ERROR_ACCESS_DENIED.0,
        }
    }
    (adapter, blocked)
}

/// How the PC is connected, read now.
pub fn network_snapshot() -> NetworkSnapshot {
    let _com = enter_com();
    read_snapshot()
}

/// The adapter asked for (by id), or the first one when none is named.
fn interface_for(client: &WlanClient, adapter: Option<&str>) -> Result<GUID, String> {
    let interfaces = client.interfaces();
    let found = match adapter {
        Some(id) => interfaces.iter().find(|interface| adapter_id(&interface.InterfaceGuid) == id),
        None => interfaces.first(),
    };
    found.map(|interface| interface.InterfaceGuid).ok_or_else(|| "No such Wi-Fi adapter".to_string())
}

fn check(status: u32, action: &str) -> Result<(), String> {
    if status == ERROR_SUCCESS.0 {
        Ok(())
    } else if status == ERROR_ACCESS_DENIED.0 {
        Err(format!("Windows refused to {action} (location access is off)"))
    } else {
        Err(format!("Cannot {action} (error {status})"))
    }
}

/// The networks in range, strongest first, one entry per name. `scan` asks
/// the adapter for a fresh look (its results arrive a few seconds later,
/// with a notification).
pub fn wifi_networks(adapter: Option<&str>, scan: bool) -> WifiScan {
    let Some(client) = WlanClient::open() else {
        return WifiScan::default();
    };
    let Ok(interface) = interface_for(&client, adapter) else {
        return WifiScan::default();
    };
    if scan {
        // SAFETY: plain request on a live interface.
        let status = unsafe { WlanScan(client.0, &interface, None, None, None) };
        if status == ERROR_ACCESS_DENIED.0 {
            return WifiScan { networks: Vec::new(), location_blocked: true };
        }
    }
    let mut list: *mut WLAN_AVAILABLE_NETWORK_LIST = std::ptr::null_mut();
    // SAFETY: the list is allocated by the API, copied out, then freed.
    let entries: Vec<WLAN_AVAILABLE_NETWORK> = unsafe {
        let status = WlanGetAvailableNetworkList(client.0, &interface, 0, None, &mut list);
        if status == ERROR_ACCESS_DENIED.0 {
            return WifiScan { networks: Vec::new(), location_blocked: true };
        }
        if status != ERROR_SUCCESS.0 || list.is_null() {
            return WifiScan::default();
        }
        let count = (*list).dwNumberOfItems as usize;
        let first = std::ptr::addr_of!((*list).Network).cast::<WLAN_AVAILABLE_NETWORK>();
        let entries = std::slice::from_raw_parts(first, count).to_vec();
        WlanFreeMemory(list.cast());
        entries
    };
    let networks = entries
        .iter()
        .map(|entry| WifiNetwork {
            ssid: ssid_text(&entry.dot11Ssid),
            signal: entry.wlanSignalQuality.min(100) as u8,
            secured: entry.bSecurityEnabled.as_bool(),
            connected: entry.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED != 0,
            known: entry.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE != 0,
        })
        .collect();
    WifiScan { networks: merge_networks(networks), location_blocked: false }
}

/// One entry per name (Windows lists a network once per profile and once
/// without), keeping what matters: connected, known, the strongest signal.
fn merge_networks(entries: Vec<WifiNetwork>) -> Vec<WifiNetwork> {
    let mut networks: Vec<WifiNetwork> = Vec::new();
    for entry in entries.into_iter().filter(|entry| !entry.ssid.is_empty()) {
        match networks.iter_mut().find(|network| network.ssid == entry.ssid) {
            Some(network) => {
                network.signal = network.signal.max(entry.signal);
                network.connected |= entry.connected;
                network.known |= entry.known;
                network.secured |= entry.secured;
            }
            None => networks.push(entry),
        }
    }
    networks.sort_by(|left, right| right.connected.cmp(&left.connected).then(right.signal.cmp(&left.signal)));
    networks
}

/// The name of the profile Windows keeps for a network, to join it again.
fn profile_name(client: &WlanClient, interface: &GUID, ssid: &str) -> Option<String> {
    let mut list: *mut WLAN_AVAILABLE_NETWORK_LIST = std::ptr::null_mut();
    // SAFETY: the list is allocated by the API, read, then freed.
    unsafe {
        if WlanGetAvailableNetworkList(client.0, interface, 0, None, &mut list) != ERROR_SUCCESS.0 || list.is_null() {
            return None;
        }
        let count = (*list).dwNumberOfItems as usize;
        let first = std::ptr::addr_of!((*list).Network).cast::<WLAN_AVAILABLE_NETWORK>();
        let name = std::slice::from_raw_parts(first, count)
            .iter()
            .find(|entry| {
                entry.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE != 0 && ssid_text(&entry.dot11Ssid) == ssid
            })
            .map(|entry| {
                let length =
                    entry.strProfileName.iter().position(|&unit| unit == 0).unwrap_or(entry.strProfileName.len());
                String::from_utf16_lossy(&entry.strProfileName[..length])
            });
        WlanFreeMemory(list.cast());
        name
    }
}

/// Joins a network Windows knows (it has its password). Unknown networks
/// go through Windows' own picker, which asks for the password.
pub fn connect_wifi(adapter: Option<&str>, ssid: &str) -> Result<(), String> {
    let client = WlanClient::open().ok_or("No Wi-Fi service")?;
    let interface = interface_for(&client, adapter)?;
    let profile = profile_name(&client, &interface, ssid).ok_or_else(|| format!("No saved profile for {ssid}"))?;
    let profile: Vec<u16> = profile.encode_utf16().chain(std::iter::once(0)).collect();
    let parameters = WLAN_CONNECTION_PARAMETERS {
        wlanConnectionMode: wlan_connection_mode_profile,
        strProfile: PCWSTR(profile.as_ptr()),
        pDot11Ssid: std::ptr::null_mut(),
        pDesiredBssidList: std::ptr::null_mut(),
        dot11BssType: dot11_BSS_type_any,
        dwFlags: 0,
    };
    // SAFETY: the parameters and the profile name outlive the call.
    check(unsafe { WlanConnect(client.0, &interface, &parameters, None) }, "join the network")
}

pub fn disconnect_wifi(adapter: Option<&str>) -> Result<(), String> {
    let client = WlanClient::open().ok_or("No Wi-Fi service")?;
    let interface = interface_for(&client, adapter)?;
    // SAFETY: plain request on a live interface.
    check(unsafe { WlanDisconnect(client.0, &interface, None) }, "leave the network")
}

/// Switches the Wi-Fi radio (the software switch, like Windows' quick settings).
pub fn set_wifi_radio(adapter: Option<&str>, on: bool) -> Result<(), String> {
    let client = WlanClient::open().ok_or("No Wi-Fi service")?;
    let interface = interface_for(&client, adapter)?;
    let state = WLAN_PHY_RADIO_STATE {
        dwPhyIndex: 0,
        dot11SoftwareRadioState: if on { dot11_radio_state_on } else { dot11_radio_state_off },
        dot11HardwareRadioState: dot11_radio_state_on,
    };
    // SAFETY: passes a local struct of the opcode's type and its size.
    let status = unsafe {
        WlanSetInterface(
            client.0,
            &interface,
            wlan_intf_opcode_radio_state,
            size_of::<WLAN_PHY_RADIO_STATE>() as u32,
            std::ptr::addr_of!(state).cast(),
            None,
        )
    };
    check(status, if on { "turn Wi-Fi on" } else { "turn Wi-Fi off" })
}

/// Wakes the monitor thread on every Wi-Fi event (connected, disconnected,
/// scan finished, radio switched).
unsafe extern "system" fn on_wlan_event(_data: *mut L2_NOTIFICATION_DATA, context: *mut core::ffi::c_void) {
    if context.is_null() {
        return;
    }
    // SAFETY: the context is the monitor's sender, leaked for the app's life.
    let signals = unsafe { &*(context as *const Sender<()>) };
    let _ = signals.send(());
}

/// Starts the monitor thread: `on_change` runs after each Wi-Fi event and
/// every few seconds (cable, internet), for the caller to compare.
pub fn watch_network(on_change: NetworkChangeHandler) -> Result<(), String> {
    thread::Builder::new()
        .name("network-monitor".into())
        .spawn(move || {
            // SAFETY: balanced with CoUninitialize when the thread ends.
            let initialized = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
            run_monitor(&on_change);
            if initialized {
                // SAFETY: balanced with the successful CoInitializeEx above.
                unsafe { CoUninitialize() };
            }
        })
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn run_monitor(on_change: &NetworkChangeHandler) {
    let (signals, received) = mpsc::channel::<()>();
    // Kept open for the thread's life: the notifications come through it.
    let client = WlanClient::open();
    if let Some(client) = &client {
        // Leaked on purpose: the WLAN service calls back with it until the app exits.
        let context = Box::into_raw(Box::new(signals.clone()));
        // SAFETY: the callback and its context stay valid for the process's life.
        let status = unsafe {
            WlanRegisterNotification(
                client.0,
                WLAN_NOTIFICATION_SOURCE_ACM,
                true,
                Some(on_wlan_event),
                Some(context as *const core::ffi::c_void),
                None,
                None,
            )
        };
        if status != ERROR_SUCCESS.0 {
            log::warn!("Cannot follow Wi-Fi changes (error {status}): checked every few seconds instead");
        }
    }
    loop {
        match received.recv_timeout(POLL_INTERVAL) {
            Ok(()) => while received.recv_timeout(SETTLE).is_ok() {},
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        on_change();
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn network(ssid: &str, signal: u8, connected: bool, known: bool) -> WifiNetwork {
        WifiNetwork { ssid: ssid.to_string(), signal, secured: true, connected, known }
    }

    #[test]
    fn a_network_listed_twice_merges_and_the_connected_one_leads() {
        let merged = merge_networks(vec![
            network("Cafe", 40, false, false),
            network("Home", 60, false, true),
            network("Home", 70, true, false),
            network("", 90, false, false),
            network("Office", 80, false, false),
        ]);
        let names: Vec<&str> = merged.iter().map(|network| network.ssid.as_str()).collect();
        assert_eq!(names, ["Home", "Office", "Cafe"], "hidden networks are left out");
        assert!(merged[0].connected && merged[0].known);
        assert_eq!(merged[0].signal, 70);
    }

    #[test]
    fn ssids_never_read_past_their_length() {
        let mut ssid = DOT11_SSID { uSSIDLength: 4, ucSSID: [b'x'; 32] };
        ssid.ucSSID[..4].copy_from_slice(b"Home");
        assert_eq!(ssid_text(&ssid), "Home");
        ssid.uSSIDLength = 99;
        assert_eq!(ssid_text(&ssid).len(), 32);
    }
}
