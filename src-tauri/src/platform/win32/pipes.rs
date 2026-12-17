//! One-way local pipes between the app and its administrator helper, with a
//! check of who stands at the other end (its executable).
//!
//! One pipe per direction: a pipe opened for blocking reads and writes does
//! one at a time, so a read waiting for the next message would hold every write.

use std::fs::{File, OpenOptions};
use std::os::windows::io::{AsRawHandle, FromRawHandle};

use windows::core::HSTRING;
use windows::Win32::Foundation::{ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_INBOUND, PIPE_ACCESS_OUTBOUND};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, GetNamedPipeServerProcessId, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};

use super::process::process_image_path;

const BUFFER_SIZE: u32 = 64 * 1024;

fn full_name(name: &str) -> String {
    format!(r"\\.\pipe\{name}")
}

/// The app's end of a pipe, created but not yet joined. `incoming`: the app reads from it.
pub fn create_pipe(name: &str, incoming: bool) -> Result<File, String> {
    let access = if incoming { PIPE_ACCESS_INBOUND } else { PIPE_ACCESS_OUTBOUND };
    // SAFETY: the handle is checked, then owned by the File.
    let handle = unsafe {
        CreateNamedPipeW(
            &HSTRING::from(full_name(name)),
            // Refused if someone else already made one under this name.
            access | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            BUFFER_SIZE,
            BUFFER_SIZE,
            0,
            None,
        )
    };
    if handle.is_invalid() {
        return Err(format!("Cannot create the helper's pipe: {}", windows::core::Error::from_thread()));
    }
    // SAFETY: a valid handle nobody else owns.
    Ok(unsafe { File::from_raw_handle(handle.0) })
}

/// Waits until the other side opens it.
pub fn wait_for_peer(pipe: &File) -> Result<(), String> {
    // SAFETY: the handle lives as long as the File.
    match unsafe { ConnectNamedPipe(HANDLE(pipe.as_raw_handle()), None) } {
        Err(error) if error.code() != ERROR_PIPE_CONNECTED.to_hresult() => {
            Err(format!("The helper did not connect: {error}"))
        }
        _ => Ok(()),
    }
}

/// The helper's end of a pipe the app created. `write`: the helper writes into it.
pub fn open_pipe(name: &str, write: bool) -> Result<File, String> {
    OpenOptions::new().read(!write).write(write).open(full_name(name)).map_err(|error| format!("{error}"))
}

/// The executable at the other end: the client when `server_side`, else the server.
pub fn pipe_peer_path(pipe: &File, server_side: bool) -> Option<String> {
    let handle = HANDLE(pipe.as_raw_handle());
    let mut process_id = 0u32;
    // SAFETY: writes the id into a local.
    let found = unsafe {
        if server_side {
            GetNamedPipeClientProcessId(handle, &mut process_id)
        } else {
            GetNamedPipeServerProcessId(handle, &mut process_id)
        }
    };
    found.ok()?;
    process_image_path(process_id)
}
