//! The status area's network: the connection, kept current by Windows'
//! Wi-Fi notifications and a light poll, plus the networks in range of the
//! adapter the panel shows, listed only while the network panel is open.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::WINDOW_LABEL;
use crate::platform::{self, NetworkSnapshot, WifiScan};

pub mod events {
    /// The connection changed (NetworkSnapshot).
    pub const NETWORK: &str = "status-area:network";
    /// The networks in range changed (WifiScan), sent only while the panel lists them.
    pub const NETWORKS: &str = "status-area:networks";
}

#[derive(Default)]
struct State {
    snapshot: NetworkSnapshot,
    scan: WifiScan,
    /// The adapter whose networks the open panel lists; None: not listing.
    listed_adapter: Option<Option<String>>,
}

#[derive(Default)]
pub struct NetworkService {
    state: Mutex<State>,
}

impl NetworkService {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// What the page reads when it loads.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkView {
    #[serde(flatten)]
    pub snapshot: NetworkSnapshot,
}

fn log_failure<T, E: std::fmt::Display>(action: &str, outcome: Result<T, E>) {
    if let Err(error) = outcome {
        log::warn!("Cannot {action}: {error}");
    }
}

/// Reads the connection once and starts following it.
pub fn start(app: &AppHandle) {
    let service = NetworkService::default();
    service.state().snapshot = platform::network_snapshot();
    app.manage(service);
    let handle = app.clone();
    if let Err(error) = platform::watch_network(Box::new(move || refresh(&handle))) {
        log::warn!("Cannot follow the network: {error}");
    }
}

pub fn view(app: &AppHandle) -> NetworkView {
    NetworkView { snapshot: app.state::<NetworkService>().state().snapshot.clone() }
}

/// Re-reads the connection (and the networks, while listed); tells the page what changed.
fn refresh(app: &AppHandle) {
    let next = platform::network_snapshot();
    let service = app.state::<NetworkService>();
    let changed = {
        let mut state = service.state();
        let changed = state.snapshot != next;
        state.snapshot = next.clone();
        changed
    };
    if changed {
        log_failure("update the network state", app.emit_to(WINDOW_LABEL, events::NETWORK, next));
    }
    refresh_networks(app);
}

fn refresh_networks(app: &AppHandle) {
    let service = app.state::<NetworkService>();
    let Some(adapter) = service.state().listed_adapter.clone() else {
        return;
    };
    let next = platform::wifi_networks(adapter.as_deref(), false);
    let changed = {
        let mut state = service.state();
        let changed = state.scan != next;
        state.scan = next.clone();
        changed
    };
    if changed {
        log_failure("update the networks", app.emit_to(WINDOW_LABEL, events::NETWORKS, next));
    }
}

/// The network panel lists an adapter's networks (`watched`), or stopped.
/// Listing asks the adapter for a fresh scan; its results come back through the monitor.
pub fn watch_networks(app: &AppHandle, watched: bool, adapter: Option<String>) -> WifiScan {
    let service = app.state::<NetworkService>();
    if !watched {
        service.state().listed_adapter = None;
        return WifiScan::default();
    }
    let scan = platform::wifi_networks(adapter.as_deref(), true);
    let mut state = service.state();
    state.listed_adapter = Some(adapter);
    state.scan = scan.clone();
    scan
}

pub fn connect(app: &AppHandle, adapter: Option<&str>, ssid: &str) -> Result<(), String> {
    platform::connect_wifi(adapter, ssid)?;
    refresh(app);
    Ok(())
}

pub fn disconnect(app: &AppHandle, adapter: Option<&str>) -> Result<(), String> {
    platform::disconnect_wifi(adapter)?;
    refresh(app);
    Ok(())
}

pub fn set_wifi(app: &AppHandle, adapter: Option<&str>, on: bool) -> Result<(), String> {
    platform::set_wifi_radio(adapter, on)?;
    refresh(app);
    Ok(())
}
