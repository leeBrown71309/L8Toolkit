//! The scheduled task that starts the app as soon as the user signs in.
//!
//! Explorer runs the registry's `Run` entries late and one after the other:
//! it first waits for the `RunOnce` commands (Edge's cleanup alone can take
//! 50 s after an update), then for each app ahead in the list. A task with a
//! sign-in trigger skips that queue. It belongs to the user and runs without
//! elevation, so creating it needs no administrator rights.

use windows::core::{BSTR, HRESULT, PWSTR};
use windows::Win32::Foundation::ERROR_FILE_NOT_FOUND;
use windows::Win32::Security::Authentication::Identity::{GetUserNameExW, NameSamCompatible};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::TaskScheduler::{
    ITaskFolder, ITaskService, TaskScheduler, TASK_CREATE_OR_UPDATE, TASK_LOGON_INTERACTIVE_TOKEN,
};
use windows::Win32::System::Variant::VARIANT;

use super::com::enter_com;

const ROOT_FOLDER: &str = "\\";

/// The signed-in account as `DOMAIN\user`.
pub(super) fn account_name() -> Result<String, String> {
    let mut buffer = [0u16; 512];
    let mut size = buffer.len() as u32;
    // SAFETY: writes at most `size` units into the local buffer.
    let found = unsafe { GetUserNameExW(NameSamCompatible, Some(PWSTR(buffer.as_mut_ptr())), &mut size) };
    if !found {
        return Err("Cannot read the name of the signed-in account".to_string());
    }
    Ok(String::from_utf16_lossy(&buffer[..size as usize]))
}

/// Task names are shared by every account of the PC, hence the user's name.
/// The uninstaller rebuilds this name (`windows/installer-hooks.nsh`), and so
/// does `scripts/remove-dev-app.ps1`: keep the three in step.
pub(super) fn task_name(product_name: &str, account: &str) -> String {
    let user = account.rsplit('\\').next().unwrap_or(account);
    format!("{product_name} - {user}")
}

pub(super) fn escape_xml(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// What the task runs, as written in its definition.
fn action_xml(executable: &str, argument: &str) -> String {
    format!("<Command>{}</Command><Arguments>{}</Arguments>", escape_xml(executable), escape_xml(argument))
}

/// The defaults of the Task Scheduler do not fit an app that stays open: it
/// would stop it after 3 days, skip it on battery, and run it with a lowered
/// priority (7); 4 is the priority of an app started by hand.
fn task_xml(account: &str, executable: &str, argument: &str) -> String {
    let account = escape_xml(account);
    let action = action_xml(executable, argument);
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><LogonTrigger><UserId>{account}</UserId></LogonTrigger></Triggers>
  <Principals>
    <Principal id="User">
      <UserId>{account}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="User"><Exec>{action}</Exec></Actions>
</Task>"#
    )
}

/// True when a registered definition already runs this command. Windows lays
/// the definition out its own way: the spaces between the tags do not count.
pub(super) fn runs_command(registered_xml: &str, executable: &str, argument: &str) -> bool {
    let compact: String = registered_xml.lines().map(str::trim).collect();
    compact.contains(&action_xml(executable, argument))
}

pub(super) fn is_missing(error: &windows::core::Error) -> bool {
    error.code() == HRESULT::from_win32(ERROR_FILE_NOT_FOUND.0)
}

/// The caller must have entered a COM apartment.
pub(super) fn root_folder() -> windows::core::Result<ITaskFolder> {
    let none = VARIANT::default();
    // SAFETY: plain COM calls; the empty variants mean "this PC, this user".
    unsafe {
        let service: ITaskService = CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER)?;
        service.Connect(&none, &none, &none, &none)?;
        service.GetFolder(&BSTR::from(ROOT_FOLDER))
    }
}

/// Makes `executable argument` start when the user signs in. Writes nothing
/// when the task is already there, enabled, and runs that very command.
pub fn enable_sign_in_task(product_name: &str, executable: &str, argument: &str) -> Result<(), String> {
    let _com = enter_com();
    let account = account_name()?;
    let name = BSTR::from(task_name(product_name, &account));
    let definition = BSTR::from(task_xml(&account, executable, argument));
    let none = VARIANT::default();
    // SAFETY: plain COM calls on interfaces owned here.
    let outcome = unsafe {
        root_folder().and_then(|folder| {
            if let Ok(task) = folder.GetTask(&name) {
                let enabled = task.Enabled().is_ok_and(|enabled| enabled.as_bool());
                if enabled && task.Xml().is_ok_and(|xml| runs_command(&xml.to_string(), executable, argument)) {
                    return Ok(());
                }
            }
            folder
                .RegisterTask(
                    &name,
                    &definition,
                    TASK_CREATE_OR_UPDATE.0,
                    &none,
                    &none,
                    TASK_LOGON_INTERACTIVE_TOKEN,
                    &none,
                )
                .map(|_| ())
        })
    };
    outcome.map_err(|error| format!("Cannot create the sign-in task: {error}"))
}

/// Removes the task; one that does not exist is fine.
pub fn disable_sign_in_task(product_name: &str) -> Result<(), String> {
    let _com = enter_com();
    let name = BSTR::from(task_name(product_name, &account_name()?));
    // A local, not matched on directly: a Windows error may carry a COM object,
    // and a temporary would outlive the apartment (a crash).
    // SAFETY: plain COM call on an interface owned here.
    let outcome = root_folder().and_then(|folder| unsafe { folder.DeleteTask(&name, 0) });
    match outcome {
        Err(error) if !is_missing(&error) => Err(format!("Cannot remove the sign-in task: {error}")),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ARGUMENT: &str = "--at-sign-in";

    #[test]
    fn names_the_task_after_the_product_and_the_user() {
        assert_eq!(task_name("L8 Toolkit", r"DESKTOP\lee"), "L8 Toolkit - lee");
        assert_eq!(task_name("L8 Toolkit", "lee"), "L8 Toolkit - lee");
    }

    #[test]
    fn escapes_the_path_in_the_definition() {
        let xml = task_xml(r"PC\lee", r"C:\R&D <1>\app.exe", ARGUMENT);
        assert!(xml.contains(r"<Command>C:\R&amp;D &lt;1&gt;\app.exe</Command>"));
    }

    #[test]
    fn recognizes_its_own_command_whatever_the_layout() {
        let registered =
            "<Exec>\r\n      <Command>C:\\app.exe</Command>\r\n      <Arguments>--at-sign-in</Arguments>\r\n    </Exec>";
        assert!(runs_command(registered, r"C:\app.exe", ARGUMENT));
        assert!(!runs_command(registered, r"C:\moved\app.exe", ARGUMENT));
        assert!(!runs_command(registered, r"C:\app.exe", "--other"));
    }

    /// Talks to the real Task Scheduler (the task never runs: it waits for a
    /// sign-in and is removed at once). `cargo test -- --ignored sign_in_task`
    #[test]
    #[ignore = "registers a real scheduled task on this PC"]
    fn registers_updates_and_removes_a_real_task() {
        const PRODUCT: &str = "L8 Toolkit Task Test";
        let registered_xml = || {
            let _com = enter_com();
            let name = BSTR::from(task_name(PRODUCT, &account_name().unwrap()));
            let found = root_folder().and_then(|folder| unsafe { folder.GetTask(&name)?.Xml() });
            found.map(|xml| xml.to_string()).map_err(|error| error.to_string())
        };
        enable_sign_in_task(PRODUCT, r"C:\L8 R&D\first.exe", ARGUMENT).unwrap();
        let first = registered_xml().unwrap();
        println!("{first}");
        assert!(runs_command(&first, r"C:\L8 R&D\first.exe", ARGUMENT));

        enable_sign_in_task(PRODUCT, r"C:\L8 R&D\moved.exe", ARGUMENT).unwrap();
        assert!(runs_command(&registered_xml().unwrap(), r"C:\L8 R&D\moved.exe", ARGUMENT));

        disable_sign_in_task(PRODUCT).unwrap();
        assert!(registered_xml().is_err());
        disable_sign_in_task(PRODUCT).unwrap();
    }
}
