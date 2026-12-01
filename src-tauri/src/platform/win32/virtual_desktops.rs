//! Windows' virtual desktops, read from where Explorer records them.
//!
//! There is no public API to list them; Explorer keeps the list, the current
//! one and their names under `HKCU\…\Explorer\VirtualDesktops`. With a single
//! desktop the list is absent. Switching and creating go through Windows'
//! own shortcuts (see `send_system_shortcut`), so nothing undocumented is
//! ever called.

use windows::core::{w, PCWSTR};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_BINARY, RRF_RT_REG_SZ};

use crate::platform::VirtualDesktops;

const KEY: PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VirtualDesktops");
const GUID_SIZE: usize = 16;

fn read_binary(key: PCWSTR, value: PCWSTR) -> Option<Vec<u8>> {
    let mut size = 0u32;
    // SAFETY: first call sizes the buffer, second fills it; both write into locals.
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, key, value, RRF_RT_REG_BINARY, None, None, Some(&mut size)).ok().ok()?;
        let mut bytes = vec![0u8; size as usize];
        RegGetValueW(
            HKEY_CURRENT_USER,
            key,
            value,
            RRF_RT_REG_BINARY,
            None,
            Some(bytes.as_mut_ptr().cast()),
            Some(&mut size),
        )
        .ok()
        .ok()?;
        bytes.truncate(size as usize);
        Some(bytes)
    }
}

fn read_text(key: &str, value: PCWSTR) -> Option<String> {
    let key: Vec<u16> = key.encode_utf16().chain(Some(0)).collect();
    let mut buffer = [0u16; 256];
    let mut size = (buffer.len() * 2) as u32;
    // SAFETY: writes at most `size` bytes into the local buffer.
    unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            PCWSTR(key.as_ptr()),
            value,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
        .ok()
        .ok()?;
    }
    let end = buffer.iter().position(|&unit| unit == 0).unwrap_or(buffer.len());
    let text = String::from_utf16_lossy(&buffer[..end]);
    (!text.is_empty()).then_some(text)
}

/// "{0B84269F-D821-4FBC-…}" for a GUID stored as 16 little-endian bytes.
fn guid_text(bytes: &[u8]) -> String {
    let field = |range: std::ops::Range<usize>, reverse: bool| {
        let mut part = bytes[range].to_vec();
        if reverse {
            part.reverse();
        }
        part.iter().map(|byte| format!("{byte:02X}")).collect::<String>()
    };
    format!(
        "{{{}-{}-{}-{}-{}}}",
        field(0..4, true),
        field(4..6, true),
        field(6..8, true),
        field(8..10, false),
        field(10..16, false)
    )
}

/// The desktops in Explorer's order, their names, and the current one.
pub fn virtual_desktops() -> VirtualDesktops {
    let ids = read_binary(KEY, w!("VirtualDesktopIDs")).unwrap_or_default();
    let current = read_binary(KEY, w!("CurrentVirtualDesktop"));
    let desktops: Vec<&[u8]> = ids.chunks(GUID_SIZE).filter(|chunk| chunk.len() == GUID_SIZE).collect();
    if desktops.is_empty() {
        return VirtualDesktops { names: vec![None], current: 0 };
    }
    let names = desktops
        .iter()
        .map(|id| {
            read_text(
                &format!(
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\VirtualDesktops\Desktops\{}",
                    guid_text(id)
                ),
                w!("Name"),
            )
        })
        .collect();
    let current = current.and_then(|current| desktops.iter().position(|id| *id == current.as_slice())).unwrap_or(0);
    VirtualDesktops { names, current }
}
