use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

/// Long enough for any real path (the API reports a too-small buffer as an error).
const PATH_BUFFER_LENGTH: usize = 1024;

/// Process that owns a window (0 when the window is gone).
pub(super) fn window_process_id(hwnd: HWND) -> u32 {
    let mut process_id = 0u32;
    // SAFETY: plain query writing into a local integer.
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut process_id)) };
    process_id
}

/// Full path of a process' executable. Needs only limited query rights, so it
/// works for most processes, elevated ones excepted.
pub(super) fn process_image_path(process_id: u32) -> Option<String> {
    if process_id == 0 {
        return None;
    }
    // SAFETY: the process handle is closed before returning.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id).ok()?;
        let mut buffer = [0u16; PATH_BUFFER_LENGTH];
        let mut length = buffer.len() as u32;
        let queried = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut length);
        let _ = CloseHandle(process);
        queried.ok()?;
        Some(String::from_utf16_lossy(&buffer[..length as usize]))
    }
}
