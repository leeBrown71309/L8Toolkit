//! The scheduled task that starts L8's administrator helper.
//!
//! A task set to run "with the highest privileges" starts as administrator
//! without asking, once it exists: creating it is what needs the user's yes
//! (`register_admin_task` runs in a process Windows elevated). It has no
//! trigger: the app runs it when it starts. Only the signed-in user may run it.

use windows::core::BSTR;
use windows::Win32::System::TaskScheduler::{TASK_CREATE_OR_UPDATE, TASK_LOGON_INTERACTIVE_TOKEN};
use windows::Win32::System::Variant::VARIANT;

use super::com::enter_com;
use super::sign_in_task::{account_name, escape_xml, is_missing, root_folder, runs_command, task_name};

fn helper_task_name(product_name: &str, account: &str) -> String {
    task_name(&format!("{product_name} admin helper"), account)
}

fn helper_task_xml(account: &str, executable: &str, arguments: &str) -> String {
    let account = escape_xml(account);
    let (executable, arguments) = (escape_xml(executable), escape_xml(arguments));
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Principals>
    <Principal id="User">
      <UserId>{account}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="User"><Exec><Command>{executable}</Command><Arguments>{arguments}</Arguments></Exec></Actions>
</Task>"#
    )
}

/// The system and administrators manage it; the user may only read and run it.
fn helper_task_access(user_sid: &str) -> String {
    format!("D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;{user_sid})")
}

/// Creates or updates the task. Needs administrator rights.
pub fn register_admin_task(
    product_name: &str,
    executable: &str,
    arguments: &str,
    user_sid: &str,
) -> Result<(), String> {
    let _com = enter_com();
    let account = account_name()?;
    let name = BSTR::from(helper_task_name(product_name, &account));
    let definition = BSTR::from(helper_task_xml(&account, executable, arguments));
    let access = VARIANT::from(BSTR::from(helper_task_access(user_sid)));
    let none = VARIANT::default();
    // SAFETY: plain COM calls on interfaces owned here.
    let registered = root_folder().and_then(|folder| unsafe {
        folder.RegisterTask(
            &name,
            &definition,
            TASK_CREATE_OR_UPDATE.0,
            &none,
            &none,
            TASK_LOGON_INTERACTIVE_TOKEN,
            &access,
        )
    });
    registered.map(|_| ()).map_err(|error| format!("Cannot create the helper's task: {error}"))
}

/// Removes the task; one that does not exist is fine. Needs administrator rights.
pub fn remove_admin_task(product_name: &str) -> Result<(), String> {
    let _com = enter_com();
    let name = BSTR::from(helper_task_name(product_name, &account_name()?));
    // SAFETY: plain COM call on an interface owned here.
    let outcome = root_folder().and_then(|folder| unsafe { folder.DeleteTask(&name, 0) });
    match outcome {
        Err(error) if !is_missing(&error) => Err(format!("Cannot remove the helper's task: {error}")),
        _ => Ok(()),
    }
}

/// The task exists and runs exactly this command.
pub fn admin_task_runs(product_name: &str, executable: &str, arguments: &str) -> bool {
    let _com = enter_com();
    let Ok(account) = account_name() else { return false };
    let name = BSTR::from(helper_task_name(product_name, &account));
    // SAFETY: plain COM calls on interfaces owned here.
    let xml = root_folder().and_then(|folder| unsafe { folder.GetTask(&name)?.Xml() });
    xml.is_ok_and(|xml| runs_command(&xml.to_string(), executable, arguments))
}

/// Starts the helper through its task: as administrator, without asking.
pub fn run_admin_task(product_name: &str) -> Result<(), String> {
    let _com = enter_com();
    let name = BSTR::from(helper_task_name(product_name, &account_name()?));
    let none = VARIANT::default();
    // SAFETY: plain COM calls on interfaces owned here.
    let outcome = root_folder().and_then(|folder| unsafe { folder.GetTask(&name)?.Run(&none) });
    outcome.map(|_| ()).map_err(|error| format!("Cannot start the administrator helper: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_task_runs_the_helper_as_administrator_and_only_the_user_may_start_it() {
        let xml = helper_task_xml(r"PC\lee", r"C:\L8 & co\app.exe", "--admin-helper pipe");
        assert!(xml.contains("<RunLevel>HighestAvailable</RunLevel>"));
        assert!(!xml.contains("<Triggers>"), "started by the app, never on its own");
        assert!(xml.contains(r"<Command>C:\L8 &amp; co\app.exe</Command>"));
        assert_eq!(helper_task_access("S-1-5-21-1"), "D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;S-1-5-21-1)");
        assert_eq!(helper_task_name("L8 Toolkit", r"PC\lee"), "L8 Toolkit admin helper - lee");
    }
}
