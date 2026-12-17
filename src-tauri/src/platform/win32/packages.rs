//! Where an installed Store (MSIX) package lives now.

use windows::core::{HSTRING, PWSTR};
use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
use windows::Win32::Storage::Packaging::Appx::{GetPackagePathByFullName, GetPackagesByPackageFamily};

/// The folder of the package of this family installed for the user
/// (`Claude_pzs8sxrjxfjjc` → `C:\Program Files\WindowsApps\Claude_19.2…__pzs8sxrjxfjjc`).
/// Its name holds its version: it changes with every update.
pub fn package_location(family: &str) -> Option<String> {
    let family = HSTRING::from(family);
    let (mut count, mut length) = (0u32, 0u32);
    // SAFETY: the first call only asks for the sizes.
    let sized = unsafe { GetPackagesByPackageFamily(&family, &mut count, None, &mut length, None) };
    if sized != ERROR_INSUFFICIENT_BUFFER || count == 0 {
        return None;
    }
    let mut names = vec![PWSTR::null(); count as usize];
    let mut buffer = vec![0u16; length as usize];
    // SAFETY: both buffers have the sizes the first call gave.
    let listed = unsafe {
        GetPackagesByPackageFamily(
            &family,
            &mut count,
            Some(names.as_mut_ptr()),
            &mut length,
            Some(PWSTR(buffer.as_mut_ptr())),
        )
    };
    if listed != ERROR_SUCCESS {
        return None;
    }
    // SAFETY: each name points into `buffer`, null-terminated.
    names.iter().take(count as usize).find_map(|name| package_path(&unsafe { name.to_hstring() }))
}

fn package_path(full_name: &HSTRING) -> Option<String> {
    let mut length = 0u32;
    // SAFETY: the first call only asks for the size.
    let sized = unsafe { GetPackagePathByFullName(full_name, &mut length, None) };
    if sized != ERROR_INSUFFICIENT_BUFFER {
        return None;
    }
    let mut path = vec![0u16; length as usize];
    // SAFETY: the buffer has the size the first call gave.
    if unsafe { GetPackagePathByFullName(full_name, &mut length, Some(PWSTR(path.as_mut_ptr()))) } != ERROR_SUCCESS {
        return None;
    }
    let end = path.iter().position(|&unit| unit == 0).unwrap_or(path.len());
    Some(String::from_utf16_lossy(&path[..end]))
}
