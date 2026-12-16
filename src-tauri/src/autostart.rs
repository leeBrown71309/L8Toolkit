//! "Launch at startup". On Windows a scheduled task starts the app right at
//! sign-in; the OS login items (the registry's Run key there) start it much
//! later, so they only serve where the task cannot be created.

use std::time::Duration;

use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::platform;

/// Tells a start made by Windows at sign-in from one made by the user.
pub const AT_SIGN_IN_ARGUMENT: &str = "--at-sign-in";

/// A shell that shows no taskbar at all must not keep the app from starting.
const TASKBAR_TIMEOUT: Duration = Duration::from_secs(15);

/// Started at sign-in, the app may be ahead of Explorer. The dock reads the
/// taskbar's state to give it back later, and reserves its strip through it:
/// both need the taskbar to be there.
pub fn wait_for_desktop_if_signing_in() {
    if std::env::args().any(|argument| argument == AT_SIGN_IN_ARGUMENT) {
        platform::wait_for_taskbar(TASKBAR_TIMEOUT);
    }
}

pub fn sync(app: &AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        match enable_task(app) {
            // Both would start the app twice.
            Ok(()) => return remove_login_item(app),
            Err(error) => log::warn!("{error}; using the login items instead"),
        }
        let launcher = app.autolaunch();
        if launcher.is_enabled().unwrap_or(false) {
            return Ok(());
        }
        return launcher.enable().map_err(describe);
    }
    platform::disable_sign_in_task(&product_name(app))?;
    remove_login_item(app)
}

fn enable_task(app: &AppHandle) -> Result<(), String> {
    let executable = std::env::current_exe().map_err(|error| format!("Cannot find the app's own path: {error}"))?;
    platform::enable_sign_in_task(&product_name(app), &executable.to_string_lossy(), AT_SIGN_IN_ARGUMENT)
}

/// The release and the test copy each have their own task.
fn product_name(app: &AppHandle) -> String {
    app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone())
}

fn remove_login_item(app: &AppHandle) -> Result<(), String> {
    app.autolaunch().disable().map_err(describe)
}

fn describe(error: tauri_plugin_autostart::Error) -> String {
    format!("Cannot update launch at startup: {error}")
}
