//! Administrator rights: which windows belong to an app running as
//! administrator (Windows keeps them out of an ordinary app's reach), and
//! starting this app with those rights for a moment (Windows asks the user).

use std::sync::Mutex;
use std::time::{Duration, Instant};

use windows::core::{w, HSTRING, PWSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows::Win32::Security::{
    GetTokenInformation, TokenElevation, TokenUser, TOKEN_ELEVATION, TOKEN_QUERY, TOKEN_USER,
};
use windows::Win32::System::Console::FreeConsole;
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetExitCodeProcess, OpenProcess, OpenProcessToken, WaitForSingleObject, INFINITE,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SW_HIDE};

use super::process::window_process_id;

/// A window's process keeps its rights: the answer is kept this long.
const REMEMBERED_FOR: Duration = Duration::from_secs(2);

/// The last process asked about: the foreground one, asked at every key.
static LAST_ANSWER: Mutex<Option<(u32, bool, Instant)>> = Mutex::new(None);

/// True when the process runs with more rights than an ordinary app: as
/// administrator, or as the system. A token this process may not even read
/// is one of those.
fn is_elevated_process(process_id: u32) -> bool {
    if process_id == 0 {
        return false;
    }
    // SAFETY: handles closed before returning; the token information is read into a local of its size.
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id) else {
            return true;
        };
        let mut token = HANDLE::default();
        let opened = OpenProcessToken(process, TOKEN_QUERY, &mut token);
        let _ = CloseHandle(process);
        if opened.is_err() {
            return true;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut size = 0u32;
        let read = GetTokenInformation(
            token,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        );
        let _ = CloseHandle(token);
        read.is_ok() && elevation.TokenIsElevated != 0
    }
}

/// The window belongs to an app running as administrator.
pub fn window_is_elevated(handle: isize) -> bool {
    let process_id = window_process_id(windows::Win32::Foundation::HWND(handle as *mut _));
    let mut last = LAST_ANSWER.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some((known, elevated, at)) = *last {
        if known == process_id && at.elapsed() < REMEMBERED_FOR {
            return elevated;
        }
    }
    let elevated = is_elevated_process(process_id);
    *last = Some((process_id, elevated, Instant::now()));
    elevated
}

/// The window in front belongs to an app running as administrator.
pub fn foreground_is_elevated() -> bool {
    // SAFETY: plain query.
    let foreground = unsafe { GetForegroundWindow() };
    !foreground.is_invalid() && window_is_elevated(foreground.0 as isize)
}

/// A development build opens a console: a process that shows nothing closes it.
pub fn free_console() {
    // SAFETY: plain call; failing only means there was no console.
    let _ = unsafe { FreeConsole() };
}

/// This very process runs as administrator.
pub fn running_elevated() -> bool {
    is_elevated_process(std::process::id())
}

/// The signed-in user's security id (`S-1-5-21-…`), to give only them a right.
pub fn user_sid() -> Result<String, String> {
    // SAFETY: the token is closed before returning; the buffer holds what Windows asks for.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).map_err(|error| format!("{error}"))?;
        let mut size = 0u32;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut size);
        let mut buffer = vec![0u8; size as usize];
        let read = GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), size, &mut size);
        let _ = CloseHandle(token);
        read.map_err(|error| format!("Cannot read the user's identity: {error}"))?;
        let user = &*(buffer.as_ptr() as *const TOKEN_USER);
        let mut text = PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut text).map_err(|error| format!("{error}"))?;
        let sid = text.to_string().map_err(|error| format!("{error}"));
        let _ = LocalFree(Some(HLOCAL(text.0.cast())));
        sid
    }
}

/// Runs this app again with administrator rights and `arguments`, after the
/// user said yes in Windows' prompt, and waits for it. Its exit code.
pub fn run_elevated_and_wait(arguments: &str) -> Result<u32, String> {
    let executable = std::env::current_exe().map_err(|error| format!("Cannot find the app's own path: {error}"))?;
    let file = HSTRING::from(executable.as_os_str());
    let parameters = HSTRING::from(arguments);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: w!("runas"),
        lpFile: windows::core::PCWSTR(file.as_ptr()),
        lpParameters: windows::core::PCWSTR(parameters.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    // SAFETY: the strings outlive the call; the process handle is closed before returning.
    unsafe {
        ShellExecuteExW(&mut info).map_err(|error| format!("Windows did not start it as administrator: {error}"))?;
        if info.hProcess.is_invalid() {
            return Err("Windows started nothing".to_string());
        }
        WaitForSingleObject(info.hProcess, INFINITE);
        let mut code = 0u32;
        let read = GetExitCodeProcess(info.hProcess, &mut code);
        let _ = CloseHandle(info.hProcess);
        read.map_err(|error| format!("{error}"))?;
        Ok(code)
    }
}
