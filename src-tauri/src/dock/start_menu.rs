//! The Start button's right-click menu: the same links as Windows' Win+X
//! menu, drawn by the dock's popover right above the button (Win+X itself
//! opens where Windows' own Start button would be, not ours).

use serde::Deserialize;

use crate::platform::{self, ShellVerb, SystemShortcut};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StartAction {
    InstalledApps,
    MobilityCenter,
    PowerOptions,
    EventViewer,
    System,
    DeviceManager,
    NetworkConnections,
    DiskManagement,
    ComputerManagement,
    Terminal,
    TerminalAdmin,
    TaskManager,
    Settings,
    FileExplorer,
    Search,
    Run,
    Sleep,
    SignOut,
    Restart,
    ShutDown,
    Desktop,
    Lock,
    /// Phone Link, from the Start panel's phone card.
    Phone,
    /// The user's account settings (the Start panel's profile).
    Account,
    /// The Start panel's quick access to the user's folders.
    Documents,
    Pictures,
    Downloads,
}

enum Launch {
    Open(&'static str),
    Admin(&'static str),
    Command(&'static str, &'static str),
    Shortcut(SystemShortcut),
    Lock,
}

fn launch_of(action: StartAction) -> Launch {
    match action {
        StartAction::InstalledApps => Launch::Open("ms-settings:appsfeatures"),
        StartAction::MobilityCenter => Launch::Open("mblctr.exe"),
        StartAction::PowerOptions => Launch::Open("ms-settings:powersleep"),
        StartAction::EventViewer => Launch::Open("eventvwr.msc"),
        StartAction::System => Launch::Open("ms-settings:about"),
        StartAction::DeviceManager => Launch::Open("devmgmt.msc"),
        StartAction::NetworkConnections => Launch::Open("ms-settings:network"),
        StartAction::DiskManagement => Launch::Open("diskmgmt.msc"),
        StartAction::ComputerManagement => Launch::Open("compmgmt.msc"),
        StartAction::Terminal => Launch::Open("wt.exe"),
        StartAction::TerminalAdmin => Launch::Admin("wt.exe"),
        StartAction::TaskManager => Launch::Open("taskmgr.exe"),
        StartAction::Settings => Launch::Open("ms-settings:"),
        StartAction::FileExplorer => Launch::Open("explorer.exe"),
        StartAction::Search => Launch::Shortcut(SystemShortcut::Search),
        StartAction::Run => Launch::Shortcut(SystemShortcut::Run),
        // Windows' "Sleep": suspend, never hibernate.
        StartAction::Sleep => Launch::Command("rundll32.exe", "powrprof.dll,SetSuspendState 0,1,0"),
        StartAction::SignOut => Launch::Command("shutdown.exe", "/l"),
        StartAction::Restart => Launch::Command("shutdown.exe", "/r /t 0"),
        StartAction::ShutDown => Launch::Command("shutdown.exe", "/s /t 0"),
        StartAction::Desktop => Launch::Shortcut(SystemShortcut::ShowDesktop),
        StartAction::Lock => Launch::Lock,
        StartAction::Phone => Launch::Open(r"shell:AppsFolder\Microsoft.YourPhone_8wekyb3d8bbwe!App"),
        StartAction::Account => Launch::Open("ms-settings:accounts"),
        StartAction::Documents => Launch::Open("shell:Personal"),
        StartAction::Pictures => Launch::Open("shell:My Pictures"),
        StartAction::Downloads => Launch::Open("shell:Downloads"),
    }
}

/// Runs a Start menu entry.
pub fn run(action: StartAction) {
    let outcome = match launch_of(action) {
        Launch::Open(target) => platform::shell_open(target, ShellVerb::Open),
        Launch::Admin(target) => platform::shell_open(target, ShellVerb::RunAsAdmin),
        Launch::Command(program, arguments) => platform::launch_shell_target(program, arguments, ""),
        Launch::Shortcut(shortcut) => platform::send_system_shortcut(shortcut),
        Launch::Lock => platform::lock_workstation(),
    };
    if let Err(error) = outcome {
        log::warn!("Cannot run {action:?}: {error}");
    }
}
