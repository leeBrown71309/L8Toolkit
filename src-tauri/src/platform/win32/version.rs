//! Which Windows this is, down to the last update.

use std::ffi::c_void;
use std::mem::size_of;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{
    RegGetValueW, HKEY_LOCAL_MACHINE, REG_ROUTINE_FLAGS, RRF_RT_REG_DWORD, RRF_RT_REG_SZ,
};

const VERSION_KEY: PCWSTR = w!("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion");

fn read(value: PCWSTR, kind: REG_ROUTINE_FLAGS, data: *mut c_void, mut size: u32) -> bool {
    // SAFETY: the callers give a local buffer with its exact size.
    let status =
        unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, VERSION_KEY, value, kind, None, Some(data), Some(&mut size)) };
    status == ERROR_SUCCESS
}

/// "26100.4652": the build and its update number. Empty parts when unreadable.
pub fn windows_build() -> String {
    let mut build = [0u16; 16];
    let mut update = 0u32;
    if !read(w!("CurrentBuildNumber"), RRF_RT_REG_SZ, build.as_mut_ptr().cast(), size_of_val(&build) as u32) {
        log::warn!("Cannot read the Windows build");
    }
    if !read(w!("UBR"), RRF_RT_REG_DWORD, (&mut update as *mut u32).cast(), size_of::<u32>() as u32) {
        log::debug!("This Windows has no update number");
    }
    let end = build.iter().position(|&unit| unit == 0).unwrap_or(build.len());
    format!("{}.{update}", String::from_utf16_lossy(&build[..end]))
}
