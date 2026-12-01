//! Reads Windows' jump list files (see `dock/jump_list.rs` for the layout)
//! and finds the ids an app's jump list is filed under.
//!
//! Custom destinations hold shell objects serialized one after the other,
//! each preceded by its class id: Windows itself decodes them here
//! (`IPersistStream::Load` reads exactly one object and leaves the stream
//! right after it), so no part of the link format is reimplemented.

use std::fs;
use std::path::Path;

use windows::core::{Interface, GUID, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, HWND};
use windows::Win32::Storage::EnhancedStorage::{
    PKEY_AppUserModel_ID, PKEY_AppUserModel_IsDestListSeparator, PKEY_Title,
};
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Com::StructuredStorage::{PropVariantToBoolean, PropVariantToStringAlloc, StgOpenStorage};
use windows::Win32::System::Com::{
    CoCreateInstance, IPersistStream, IStream, CLSCTX_INPROC_SERVER, STGM_READ, STGM_SHARE_DENY_WRITE,
    STGM_SHARE_EXCLUSIVE, STREAM_SEEK_CUR, STREAM_SEEK_SET,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{
    FOLDERID_LocalAppData, FOLDERID_ProgramFilesX64, FOLDERID_ProgramFilesX86, FOLDERID_RoamingAppData,
    FOLDERID_System, FOLDERID_Windows, IShellItem, IShellLinkW, SHCreateMemStream, SHGetKnownFolderPath,
    SHGetNameFromIDList, ShellExecuteExW, ShellItem, ShellLink, KF_FLAG_DEFAULT, SEE_MASK_FLAG_NO_UI,
    SHELLEXECUTEINFOW, SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_NORMALDISPLAY,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use super::com::{enter_com, take_com_string};
use crate::platform::{RawJumpCategory, ShellLinkInfo};

/// Closes every category of a custom destinations file.
const CATEGORY_FOOTER: u32 = 0xBABF_FBAB;
const CATEGORY_CUSTOM: u32 = 0;
const CATEGORY_KNOWN: u32 = 1;
const CATEGORY_TASKS: u32 = 2;
/// A path, a title or arguments never need more.
const TEXT_BUFFER: usize = 2048;
/// More is a damaged file, not a jump list.
const MAX_ENTRIES: u32 = 200;

fn hwnd(handle: isize) -> HWND {
    HWND(handle as *mut core::ffi::c_void)
}

fn wide_text(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|&unit| unit == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

/// The AppUserModelID a window declares (browsers, Electron apps set one).
pub fn window_app_id(handle: isize) -> Option<String> {
    let _com = enter_com();
    // SAFETY: shell property store of a live window; the value is copied out.
    unsafe {
        let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd(handle)).ok()?;
        let value = store.GetValue(&PKEY_AppUserModel_ID).ok()?;
        let text = take_com_string(PropVariantToStringAlloc(&value).ok()?);
        (!text.is_empty()).then_some(text)
    }
}

/// The id of a packaged (Store or MSIX) app's process.
pub fn process_package_app_id(process_id: u32) -> Option<String> {
    // SAFETY: the handle is closed before returning; the buffer is sized by the API.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id).ok()?;
        let mut buffer = [0u16; 512];
        let mut length = buffer.len() as u32;
        let result = GetApplicationUserModelId(process, &mut length, Some(PWSTR(buffer.as_mut_ptr())));
        let _ = CloseHandle(process);
        (result == ERROR_SUCCESS).then(|| wide_text(&buffer)).filter(|id| !id.is_empty())
    }
}

/// Known folders Windows writes as a GUID at the start of an implicit app id.
pub fn known_folder_roots() -> Vec<(String, String)> {
    let folders = [
        FOLDERID_ProgramFilesX64,
        FOLDERID_ProgramFilesX86,
        FOLDERID_LocalAppData,
        FOLDERID_RoamingAppData,
        FOLDERID_System,
        FOLDERID_Windows,
    ];
    folders
        .iter()
        .filter_map(|id| {
            // SAFETY: the returned string is freed by take_com_string.
            let path = take_com_string(unsafe { SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None) }.ok()?);
            (!path.is_empty()).then(|| (format!("{{{id:?}}}").to_uppercase(), path))
        })
        .collect()
}

/// The `DestList` stream of an automatic destinations file.
pub fn read_dest_list(path: &Path) -> Result<Vec<u8>, String> {
    let _com = enter_com();
    // SAFETY: read-only storage opened and released here; the stream is read
    // into a buffer of its reported size.
    unsafe {
        let storage =
            StgOpenStorage(&HSTRING::from(path.as_os_str()), None, STGM_READ | STGM_SHARE_DENY_WRITE, None, 0)
                .map_err(|error| format!("Cannot open {}: {error}", path.display()))?;
        let stream = storage
            .OpenStream(&HSTRING::from("DestList"), None, STGM_READ | STGM_SHARE_EXCLUSIVE, 0)
            .map_err(|error| format!("No DestList in {}: {error}", path.display()))?;
        let mut bytes = Vec::new();
        let mut chunk = [0u8; 8192];
        loop {
            let mut read = 0u32;
            let result = stream.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut read));
            if result.is_err() || read == 0 {
                break;
            }
            bytes.extend_from_slice(&chunk[..read as usize]);
        }
        Ok(bytes)
    }
}

struct Cursor<'a> {
    bytes: &'a [u8],
    offset: usize,
}

impl Cursor<'_> {
    fn u16(&mut self) -> Option<u16> {
        let value = self.bytes.get(self.offset..self.offset + 2)?;
        self.offset += 2;
        Some(u16::from_le_bytes([value[0], value[1]]))
    }

    fn u32(&mut self) -> Option<u32> {
        let value = self.bytes.get(self.offset..self.offset + 4)?;
        self.offset += 4;
        Some(u32::from_le_bytes([value[0], value[1], value[2], value[3]]))
    }

    fn guid(&mut self) -> Option<GUID> {
        let value: [u8; 16] = self.bytes.get(self.offset..self.offset + 16)?.try_into().ok()?;
        self.offset += 16;
        Some(GUID::from_u128(u128::from_be_bytes(guid_bytes_to_be(value))))
    }

    fn text(&mut self, units: usize) -> Option<String> {
        let raw = self.bytes.get(self.offset..self.offset + units * 2)?;
        self.offset += units * 2;
        let wide: Vec<u16> = raw.as_chunks::<2>().0.iter().map(|pair| u16::from_le_bytes(*pair)).collect();
        Some(String::from_utf16_lossy(&wide))
    }
}

/// A GUID is stored little-endian in its first three fields.
fn guid_bytes_to_be(bytes: [u8; 16]) -> [u8; 16] {
    let mut out = bytes;
    out[0..4].reverse();
    out[4..6].reverse();
    out[6..8].reverse();
    out
}

/// Decodes one serialized shell object at the stream's position (Windows
/// reads exactly its own bytes) and returns what a menu needs from it.
unsafe fn load_object(stream: &IStream, class: GUID) -> Option<ShellLinkInfo> {
    // SAFETY: COM objects created and used on this thread only.
    unsafe {
        if class == ShellLink {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            link.cast::<IPersistStream>().ok()?.Load(stream).ok()?;
            return Some(describe_link(&link));
        }
        if class == ShellItem {
            let item: IShellItem = CoCreateInstance(&ShellItem, None, CLSCTX_INPROC_SERVER).ok()?;
            item.cast::<IPersistStream>().ok()?.Load(stream).ok()?;
            let target = take_com_string(item.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING).ok()?);
            let title = take_com_string(item.GetDisplayName(SIGDN_NORMALDISPLAY).unwrap_or(PWSTR::null()));
            return Some(ShellLinkInfo {
                title,
                icon: Some(target.clone()),
                target,
                arguments: String::new(),
                working_directory: String::new(),
                separator: false,
            });
        }
        None
    }
}

unsafe fn describe_link(link: &IShellLinkW) -> ShellLinkInfo {
    // SAFETY: plain getters writing into local buffers; the property store
    // values are copied out.
    unsafe {
        let mut buffer = vec![0u16; TEXT_BUFFER];
        let mut read = |getter: &dyn Fn(&mut [u16]) -> windows::core::Result<()>| {
            buffer.fill(0);
            getter(&mut buffer).map(|()| wide_text(&buffer)).unwrap_or_default()
        };
        let mut target = read(&|out| link.GetPath(out, std::ptr::null_mut(), 0));
        let arguments = read(&|out| link.GetArguments(out));
        let working_directory = read(&|out| link.GetWorkingDirectory(out));
        let description = read(&|out| link.GetDescription(out));
        let icon_index = std::cell::Cell::new(0);
        let icon = read(&|out| {
            let mut index = icon_index.get();
            let result = link.GetIconLocation(out, &mut index);
            icon_index.set(index);
            result
        });

        // Links to shell items (no file path): their parsing name opens them.
        if target.is_empty() {
            if let Ok(pidl) = link.GetIDList() {
                if let Ok(name) = SHGetNameFromIDList(pidl, SIGDN_DESKTOPABSOLUTEPARSING) {
                    target = take_com_string(name);
                }
                windows::Win32::System::Com::CoTaskMemFree(Some(pidl as *const _));
            }
        }

        let store = link.cast::<IPropertyStore>().ok();
        let property = |key| store.as_ref().and_then(|store| store.GetValue(key).ok());
        let title = property(&PKEY_Title)
            .and_then(|value| PropVariantToStringAlloc(&value).ok())
            .map(take_com_string)
            .filter(|title| !title.is_empty())
            .unwrap_or(description);
        let separator = property(&PKEY_AppUserModel_IsDestListSeparator)
            .and_then(|value| PropVariantToBoolean(&value).ok())
            .is_some_and(|flag| flag.as_bool());

        ShellLinkInfo {
            title,
            icon: Some(if icon.is_empty() { target.clone() } else { icon }).filter(|icon| !icon.is_empty()),
            target,
            arguments,
            working_directory,
            separator,
        }
    }
}

/// Reads a custom destinations file: its categories, in the app's order.
pub fn read_custom_destinations(path: &Path) -> Result<Vec<RawJumpCategory>, String> {
    let bytes = fs::read(path).map_err(|error| format!("Cannot read {}: {error}", path.display()))?;
    let _com = enter_com();
    // SAFETY: the stream is a private copy of the file; objects are decoded on this thread.
    let stream = unsafe { SHCreateMemStream(Some(&bytes)) }.ok_or("Cannot create a memory stream")?;
    let mut cursor = Cursor { bytes: &bytes, offset: 0 };
    let (_version, count, _reserved) = (cursor.u32(), cursor.u32().unwrap_or(0), cursor.u32());
    let mut categories = Vec::new();

    for _ in 0..count.min(MAX_ENTRIES) {
        let Some(kind) = cursor.u32() else { break };
        let category = match kind {
            CATEGORY_CUSTOM => {
                let Some(length) = cursor.u16() else { break };
                let Some(name) = cursor.text(usize::from(length)) else {
                    break;
                };
                let Some(links) = read_links(&mut cursor, &stream) else {
                    break;
                };
                RawJumpCategory::Custom { name, links }
            }
            CATEGORY_KNOWN => {
                let Some(known) = cursor.u32() else { break };
                RawJumpCategory::Known(known)
            }
            CATEGORY_TASKS => {
                let Some(links) = read_links(&mut cursor, &stream) else {
                    break;
                };
                RawJumpCategory::Tasks(links)
            }
            other => {
                log::debug!("Unknown jump list category {other} in {}", path.display());
                break;
            }
        };
        categories.push(category);
        if cursor.u32() != Some(CATEGORY_FOOTER) {
            break;
        }
    }
    Ok(categories)
}

fn read_links(cursor: &mut Cursor, stream: &IStream) -> Option<Vec<ShellLinkInfo>> {
    let count = cursor.u32()?.min(MAX_ENTRIES);
    let mut links = Vec::new();
    for _ in 0..count {
        let class = cursor.guid()?;
        // SAFETY: seeking a memory stream we own, then reading one object from it.
        unsafe {
            stream.Seek(cursor.offset as i64, STREAM_SEEK_SET, None).ok()?;
            let link = load_object(stream, class)?;
            let mut position = 0u64;
            stream.Seek(0, STREAM_SEEK_CUR, Some(&mut position)).ok()?;
            cursor.offset = usize::try_from(position).ok()?;
            links.push(link);
        }
    }
    Some(links)
}

/// Runs a jump list item: a program with its arguments, a file, a folder,
/// a URL or a shell location.
pub fn launch_shell_target(target: &str, arguments: &str, working_directory: &str) -> Result<(), String> {
    let file = HSTRING::from(target);
    let parameters = HSTRING::from(arguments);
    let directory = HSTRING::from(working_directory);
    let optional = |text: &HSTRING| {
        if text.is_empty() {
            PCWSTR::null()
        } else {
            PCWSTR(text.as_ptr())
        }
    };
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_FLAG_NO_UI,
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: optional(&parameters),
        lpDirectory: optional(&directory),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    let _com = enter_com();
    // SAFETY: every string outlives the call.
    unsafe { ShellExecuteExW(&mut info) }.map_err(|error| format!("Cannot open {target}: {error}"))
}
