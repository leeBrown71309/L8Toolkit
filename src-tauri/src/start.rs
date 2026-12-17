//! What L8's Start panel shows: the user's frequent and pinned apps (the
//! same ones as the notch's search), a glance at the PC (battery, memory,
//! desktops), and every app. Recent files stay the notch's.

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::dock::{self, RecentApp};
use crate::platform::{self, BatteryStatus};
use crate::search::{SearchResult, SearchService};
use crate::settings::SettingsStore;
use crate::usage::UsageStore;

/// Two rows of six.
const FREQUENT_LIMIT: usize = 12;
/// One row, as wide as the dashboard.
const RECENT_LIMIT: usize = 7;

/// The PC at a glance, read when the panel opens.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemGlance {
    pub battery: Option<BatteryStatus>,
    /// Share of the memory in use, 0 to 100.
    pub memory_percent: Option<u8>,
    pub uptime_minutes: u64,
}

/// Windows' virtual desktops: how many, and the one on screen.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopsGlance {
    pub count: usize,
    /// From 0.
    pub current: usize,
    /// The user's name for it; None: the page shows "Desktop N".
    pub current_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartOverview {
    pub user_name: Option<String>,
    pub frequent: Vec<SearchResult>,
    /// The apps worked in last, most recent first.
    pub recent: Vec<RecentApp>,
    pub system: SystemGlance,
    pub desktops: DesktopsGlance,
}

fn desktops_glance() -> DesktopsGlance {
    let desktops = platform::virtual_desktops();
    let current = desktops.current.min(desktops.names.len().saturating_sub(1));
    DesktopsGlance {
        count: desktops.names.len().max(1),
        current,
        current_name: desktops.names.get(current).cloned().flatten(),
    }
}

/// Reads the registry: call it off the main thread.
pub fn overview(app: &AppHandle) -> StartOverview {
    StartOverview {
        user_name: platform::user_display_name(),
        frequent: app.state::<UsageStore>().frequent(FREQUENT_LIMIT),
        recent: dock::recent_apps(app, RECENT_LIMIT),
        system: SystemGlance {
            battery: platform::battery_status(),
            memory_percent: platform::memory_load(),
            uptime_minutes: platform::uptime_ms() / 60_000,
        },
        desktops: desktops_glance(),
    }
}

pub fn all_apps(app: &AppHandle) -> Vec<SearchResult> {
    let language = app.state::<SettingsStore>().language();
    app.state::<SearchService>().all_apps(language)
}
