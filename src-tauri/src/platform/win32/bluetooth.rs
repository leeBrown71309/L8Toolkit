//! Bluetooth for the status area: whether the radio is on (and switching
//! it), and the paired devices with whether each is connected.
//!
//! Nothing is polled: Windows reports the radio's changes, and a device
//! watcher reports paired devices appearing, connecting, disconnecting or
//! being removed. Connecting a classic device has no public API (Windows'
//! own quick settings use a private one): the panel sends that to Settings.

use std::sync::Mutex;
use std::thread;

use windows::core::{Interface, Ref, HSTRING};
use windows::Devices::Bluetooth::{BluetoothDevice as WinBluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::{
    DeviceInformation, DeviceInformationKind, DeviceInformationUpdate, DeviceWatcher,
};
use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
use windows_collections::{IIterable, IMapView};
use windows::Foundation::{IReference, TypedEventHandler};
use windows::core::IInspectable;

use crate::platform::{BluetoothChangeHandler, BluetoothDevice, BluetoothSnapshot};

/// The Association Endpoint property telling whether a device is connected.
const IS_CONNECTED: &str = "System.Devices.Aep.IsConnected";

#[derive(Default)]
struct State {
    radio: Option<Radio>,
    snapshot: BluetoothSnapshot,
    /// Kept alive: the watcher stops when dropped.
    watcher: Option<DeviceWatcher>,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
static HANDLER: Mutex<Option<BluetoothChangeHandler>> = Mutex::new(None);

fn with_state<R>(change: impl FnOnce(&mut State) -> R) -> R {
    let mut guard = STATE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    change(guard.get_or_insert_with(State::default))
}

fn notify() {
    if let Some(handler) = HANDLER.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_ref() {
        handler();
    }
}

fn describe(error: windows::core::Error) -> String {
    error.message().to_string()
}

/// A paired device's "connected" flag, when the properties carry it.
fn connected_flag(properties: &IMapView<HSTRING, IInspectable>) -> Option<bool> {
    let value = properties.Lookup(&HSTRING::from(IS_CONNECTED)).ok()?;
    value.cast::<IReference<bool>>().ok()?.Value().ok()
}

/// Connected devices first, then by name.
fn sort_devices(devices: &mut [BluetoothDevice]) {
    devices.sort_by(|left, right| {
        right.connected.cmp(&left.connected).then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
}

fn on_added(info: &DeviceInformation) {
    let (Ok(id), Ok(name)) = (info.Id(), info.Name()) else {
        return;
    };
    let name = name.to_string();
    if name.trim().is_empty() {
        return;
    }
    let connected = info.Properties().ok().and_then(|properties| connected_flag(&properties)).unwrap_or(false);
    with_state(|state| {
        let devices = &mut state.snapshot.devices;
        let id = id.to_string();
        match devices.iter_mut().find(|device| device.id == id) {
            Some(device) => {
                device.name = name;
                device.connected = connected;
            }
            None => devices.push(BluetoothDevice { id, name, connected }),
        }
        sort_devices(devices);
    });
    notify();
}

fn on_updated(update: &DeviceInformationUpdate) {
    let Ok(id) = update.Id() else {
        return;
    };
    let Some(connected) = update.Properties().ok().and_then(|properties| connected_flag(&properties)) else {
        return;
    };
    let changed = with_state(|state| {
        let id = id.to_string();
        let device = state.snapshot.devices.iter_mut().find(|device| device.id == id)?;
        let changed = device.connected != connected;
        device.connected = connected;
        sort_devices(&mut state.snapshot.devices);
        Some(changed)
    });
    if changed == Some(true) {
        notify();
    }
}

fn on_removed(update: &DeviceInformationUpdate) {
    let Ok(id) = update.Id() else {
        return;
    };
    let id = id.to_string();
    with_state(|state| state.snapshot.devices.retain(|device| device.id != id));
    notify();
}

fn read_radio_state(radio: &Radio) -> bool {
    radio.State().map(|state| state == RadioState::On).unwrap_or(false)
}

fn start_radio() -> Result<(), String> {
    let radios = Radio::GetRadiosAsync().and_then(|operation| operation.join()).map_err(describe)?;
    let radio = radios
        .into_iter()
        .find(|radio| radio.Kind().is_ok_and(|kind| kind == RadioKind::Bluetooth))
        .ok_or("No Bluetooth radio")?;
    let on = read_radio_state(&radio);
    radio
        .StateChanged(&TypedEventHandler::new(|sender: Ref<Radio>, _: Ref<IInspectable>| {
            if let Some(radio) = sender.as_ref() {
                let on = read_radio_state(radio);
                with_state(|state| state.snapshot.on = on);
                notify();
            }
            Ok(())
        }))
        .map_err(describe)?;
    with_state(|state| {
        state.snapshot.available = true;
        state.snapshot.on = on;
        state.radio = Some(radio);
    });
    Ok(())
}

fn start_watcher() -> Result<(), String> {
    // Classic devices (headphones, keyboards) and Low Energy ones (mice, watches).
    let classic = WinBluetoothDevice::GetDeviceSelectorFromPairingState(true).map_err(describe)?;
    let low_energy = BluetoothLEDevice::GetDeviceSelectorFromPairingState(true).map_err(describe)?;
    let selector = HSTRING::from(format!("({classic}) OR ({low_energy})"));
    let properties = IIterable::<HSTRING>::from(vec![HSTRING::from(IS_CONNECTED)]);
    let watcher = DeviceInformation::CreateWatcherWithKindAqsFilterAndAdditionalProperties(
        &selector,
        &properties,
        DeviceInformationKind::AssociationEndpoint,
    )
    .map_err(describe)?;
    watcher
        .Added(&TypedEventHandler::new(|_: Ref<DeviceWatcher>, info: Ref<DeviceInformation>| {
            if let Some(info) = info.as_ref() {
                on_added(info);
            }
            Ok(())
        }))
        .map_err(describe)?;
    watcher
        .Updated(&TypedEventHandler::new(|_: Ref<DeviceWatcher>, update: Ref<DeviceInformationUpdate>| {
            if let Some(update) = update.as_ref() {
                on_updated(update);
            }
            Ok(())
        }))
        .map_err(describe)?;
    watcher
        .Removed(&TypedEventHandler::new(|_: Ref<DeviceWatcher>, update: Ref<DeviceInformationUpdate>| {
            if let Some(update) = update.as_ref() {
                on_removed(update);
            }
            Ok(())
        }))
        .map_err(describe)?;
    watcher.Start().map_err(describe)?;
    with_state(|state| state.watcher = Some(watcher));
    Ok(())
}

/// Starts following Bluetooth; `on_change` runs after each change.
pub fn watch_bluetooth(on_change: BluetoothChangeHandler) -> Result<(), String> {
    *HANDLER.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(on_change);
    // WinRT calls block while Windows answers: off the caller's thread.
    thread::Builder::new()
        .name("bluetooth-start".into())
        .spawn(|| {
            match start_radio() {
                Ok(()) => {
                    if let Err(error) = start_watcher() {
                        log::warn!("Cannot follow the Bluetooth devices: {error}");
                    }
                }
                Err(error) => log::info!("Bluetooth not followed: {error}"),
            }
            notify();
        })
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub fn bluetooth_snapshot() -> BluetoothSnapshot {
    with_state(|state| state.snapshot.clone())
}

/// Switches the Bluetooth radio, like Windows' quick settings.
pub fn set_bluetooth(on: bool) -> Result<(), String> {
    let radio = with_state(|state| state.radio.clone()).ok_or("No Bluetooth radio")?;
    let status = radio
        .SetStateAsync(if on { RadioState::On } else { RadioState::Off })
        .and_then(|operation| operation.join())
        .map_err(describe)?;
    if status == RadioAccessStatus::Allowed {
        Ok(())
    } else {
        Err(format!("Windows refused to switch Bluetooth ({status:?})"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(name: &str, connected: bool) -> BluetoothDevice {
        BluetoothDevice { id: name.to_string(), name: name.to_string(), connected }
    }

    #[test]
    fn connected_devices_come_first() {
        let mut devices = vec![device("mouse", false), device("Headphones", true), device("keyboard", false)];
        sort_devices(&mut devices);
        let names: Vec<&str> = devices.iter().map(|device| device.name.as_str()).collect();
        assert_eq!(names, ["Headphones", "keyboard", "mouse"]);
    }
}
