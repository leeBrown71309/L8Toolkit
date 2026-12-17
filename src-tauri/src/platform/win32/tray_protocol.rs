//! What `Shell_NotifyIcon` sends to the window of class "Shell_TrayWnd":
//! a `WM_COPYDATA` whose payload (kind 1) is a small header and a
//! NOTIFYICONDATAW in which handles are 32-bit, even from 64-bit apps.
//!
//! Layout (bytes, from the start of the payload):
//! - 0 signature (0x34753423), 4 command (NIM_*)
//! - 8 + 0 cbSize, 4 hWnd, 8 uID, 12 uFlags, 16 uCallbackMessage, 20 hIcon,
//!   24 szTip (64 or 128 UTF-16 units), 280 dwState, 284 dwStateMask,
//!   800 uVersion, 936 guidItem
//!
//! Older apps send shorter structures (cbSize tells which); fields past the
//! end of what was sent are absent, never read.

/// `COPYDATASTRUCT::dwData` of a notification-area message.
pub const COPYDATA_NOTIFY_ICON: usize = 1;

pub const NIM_ADD: u32 = 0;
pub const NIM_MODIFY: u32 = 1;
pub const NIM_DELETE: u32 = 2;
pub const NIM_SETVERSION: u32 = 4;

const NIF_MESSAGE: u32 = 0x1;
const NIF_ICON: u32 = 0x2;
const NIF_TIP: u32 = 0x4;
const NIF_STATE: u32 = 0x8;
const NIF_GUID: u32 = 0x20;
const NIS_HIDDEN: u32 = 0x1;

const HEADER: usize = 8;
const OFFSET_HWND: usize = 4;
const OFFSET_ID: usize = 8;
const OFFSET_FLAGS: usize = 12;
const OFFSET_CALLBACK: usize = 16;
const OFFSET_ICON: usize = 20;
const OFFSET_TIP: usize = 24;
/// The first structure (Windows 95) had a 64-unit tip and stopped right after.
const SHORT_TIP_UNITS: usize = 64;
const LONG_TIP_UNITS: usize = 128;
const OFFSET_STATE: usize = 280;
const OFFSET_STATE_MASK: usize = 284;
const OFFSET_VERSION: usize = 800;
const OFFSET_GUID: usize = 936;
const GUID_LENGTH: usize = 16;

/// One notification-area request, as far as the sender filled it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotifyIconMessage {
    pub command: u32,
    /// The owner window (32 bits, sign-extended when used as a handle).
    pub window: u32,
    pub id: u32,
    /// Message posted to the owner on clicks.
    pub callback: Option<u32>,
    /// The icon handle (32 bits), when the request carries one.
    pub icon: Option<u32>,
    pub tip: Option<String>,
    /// Some(true): the app asks for the icon to be hidden.
    pub hidden: Option<bool>,
    pub version: Option<u32>,
    pub guid: Option<[u8; GUID_LENGTH]>,
}

fn read_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes.get(offset..offset + 4).map(|slice| u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_text(bytes: &[u8], offset: usize, units: usize) -> Option<String> {
    let slice = bytes.get(offset..offset + units * 2)?;
    let wide: Vec<u16> = slice.as_chunks::<2>().0.iter().map(|pair| u16::from_le_bytes(*pair)).collect();
    let length = wide.iter().position(|&unit| unit == 0).unwrap_or(wide.len());
    Some(String::from_utf16_lossy(&wide[..length]))
}

/// Reads a notification-area payload; None when it is too short to be one.
pub fn parse(payload: &[u8]) -> Option<NotifyIconMessage> {
    let command = read_u32(payload, 4)?;
    let data = payload.get(HEADER..)?;
    let declared = read_u32(data, 0)? as usize;
    // Only what the app declared and actually sent.
    let data = &data[..declared.min(data.len())];
    let flags = read_u32(data, OFFSET_FLAGS)?;
    let has = |flag: u32| flags & flag != 0;
    let tip_units = if data.len() >= OFFSET_TIP + LONG_TIP_UNITS * 2 { LONG_TIP_UNITS } else { SHORT_TIP_UNITS };
    let guid = has(NIF_GUID)
        .then(|| data.get(OFFSET_GUID..OFFSET_GUID + GUID_LENGTH))
        .flatten()
        .map(|slice| {
            let mut guid = [0u8; GUID_LENGTH];
            guid.copy_from_slice(slice);
            guid
        })
        .filter(|guid| guid.iter().any(|&byte| byte != 0));
    let hidden = has(NIF_STATE)
        .then(|| {
            let state = read_u32(data, OFFSET_STATE)?;
            let mask = read_u32(data, OFFSET_STATE_MASK)?;
            (mask & NIS_HIDDEN != 0).then_some(state & NIS_HIDDEN != 0)
        })
        .flatten();
    Some(NotifyIconMessage {
        command,
        window: read_u32(data, OFFSET_HWND)?,
        id: read_u32(data, OFFSET_ID)?,
        callback: has(NIF_MESSAGE).then(|| read_u32(data, OFFSET_CALLBACK)).flatten(),
        icon: has(NIF_ICON).then(|| read_u32(data, OFFSET_ICON)).flatten().filter(|&icon| icon != 0),
        tip: has(NIF_TIP).then(|| read_text(data, OFFSET_TIP, tip_units)).flatten(),
        hidden,
        // The version shares its place with the balloon timeout: only NIM_SETVERSION means it.
        version: (command == NIM_SETVERSION).then(|| read_u32(data, OFFSET_VERSION)).flatten(),
        guid,
    })
}

/// `wParam` and `lParam` of a click forwarded to the icon's owner.
/// Version 4 apps get the anchor point and the event with the icon's id;
/// older ones the id and the event alone.
pub fn click_parameters(version: u32, id: u32, event: u32, x: i32, y: i32) -> (usize, isize) {
    if version >= 4 {
        let point = ((y as u16 as u32) << 16) | (x as u16 as u32);
        let event = ((id & 0xffff) << 16) | (event & 0xffff);
        (point as usize, event as isize)
    } else {
        (id as usize, event as isize)
    }
}

/// Straight RGBA from the same icon drawn over black and over white (BGRA):
/// where they differ, the icon lets the background through. Works for every
/// kind of icon (alpha channel, mask, both), unlike reading its alpha.
pub fn rgba_from_pair(black: &[u8], white: &[u8]) -> Vec<u8> {
    let mut rgba = Vec::with_capacity(black.len());
    for (dark, light) in black.as_chunks::<4>().0.iter().zip(white.as_chunks::<4>().0) {
        // Per channel, white minus black is how much background shows: 255 - alpha.
        let see_through: u32 =
            (0..3).map(|channel| u32::from(light[channel].saturating_sub(dark[channel]))).sum::<u32>() / 3;
        let alpha = 255 - see_through.min(255);
        if alpha == 0 {
            rgba.extend_from_slice(&[0, 0, 0, 0]);
            continue;
        }
        // Over black, the color is premultiplied by alpha: undo it.
        let channel = |value: u8| ((u32::from(value) * 255 + alpha / 2) / alpha).min(255) as u8;
        rgba.extend_from_slice(&[channel(dark[2]), channel(dark[1]), channel(dark[0]), alpha as u8]);
    }
    rgba
}

#[cfg(test)]
mod tests {
    use super::*;

    const NID_FULL: usize = 956;

    #[test]
    fn opacity_comes_from_the_two_backgrounds() {
        // Opaque red, a transparent pixel, and half-transparent white (BGRA).
        let black = [0, 0, 255, 0, 0, 0, 0, 0, 128, 128, 128, 0];
        let white = [0, 0, 255, 0, 255, 255, 255, 0, 255, 255, 255, 0];
        let rgba = rgba_from_pair(&black, &white);
        assert_eq!(&rgba[0..4], &[255, 0, 0, 255]);
        assert_eq!(&rgba[4..8], &[0, 0, 0, 0]);
        assert_eq!(rgba[11], 128);
        assert!(rgba[8] >= 254, "the color itself is white");
    }

    fn payload(command: u32, flags: u32, fill: impl FnOnce(&mut [u8])) -> Vec<u8> {
        let mut bytes = vec![0u8; HEADER + NID_FULL];
        bytes[0..4].copy_from_slice(&0x3475_3423u32.to_le_bytes());
        bytes[4..8].copy_from_slice(&command.to_le_bytes());
        let data = &mut bytes[HEADER..];
        data[0..4].copy_from_slice(&(NID_FULL as u32).to_le_bytes());
        data[OFFSET_HWND..OFFSET_HWND + 4].copy_from_slice(&0x0012_04a8u32.to_le_bytes());
        data[OFFSET_ID..OFFSET_ID + 4].copy_from_slice(&7u32.to_le_bytes());
        data[OFFSET_FLAGS..OFFSET_FLAGS + 4].copy_from_slice(&flags.to_le_bytes());
        fill(data);
        bytes
    }

    fn write_u32(data: &mut [u8], offset: usize, value: u32) {
        data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }

    #[test]
    fn an_add_with_icon_tip_and_message_reads_back() {
        let bytes = payload(NIM_ADD, NIF_MESSAGE | NIF_ICON | NIF_TIP, |data| {
            write_u32(data, OFFSET_CALLBACK, 0x8001);
            write_u32(data, OFFSET_ICON, 0x0045_0123);
            for (index, unit) in "Chat".encode_utf16().enumerate() {
                data[OFFSET_TIP + index * 2..OFFSET_TIP + index * 2 + 2].copy_from_slice(&unit.to_le_bytes());
            }
        });
        let message = parse(&bytes).unwrap();
        assert_eq!(message.command, NIM_ADD);
        assert_eq!(message.window, 0x0012_04a8);
        assert_eq!(message.id, 7);
        assert_eq!(message.callback, Some(0x8001));
        assert_eq!(message.icon, Some(0x0045_0123));
        assert_eq!(message.tip.as_deref(), Some("Chat"));
        assert_eq!(message.hidden, None);
        assert_eq!(message.version, None);
    }

    #[test]
    fn fields_without_their_flag_are_ignored() {
        let bytes = payload(NIM_MODIFY, NIF_TIP, |data| write_u32(data, OFFSET_ICON, 99));
        let message = parse(&bytes).unwrap();
        assert_eq!(message.icon, None);
        assert_eq!(message.callback, None);
    }

    #[test]
    fn state_and_version_and_guid() {
        let bytes = payload(NIM_SETVERSION, NIF_STATE | NIF_GUID, |data| {
            write_u32(data, OFFSET_STATE, NIS_HIDDEN);
            write_u32(data, OFFSET_STATE_MASK, NIS_HIDDEN);
            write_u32(data, OFFSET_VERSION, 4);
            data[OFFSET_GUID] = 0xab;
        });
        let message = parse(&bytes).unwrap();
        assert_eq!(message.hidden, Some(true));
        assert_eq!(message.version, Some(4));
        assert_eq!(message.guid.map(|guid| guid[0]), Some(0xab));
    }

    #[test]
    fn short_old_structures_and_garbage_are_safe() {
        let mut bytes = payload(NIM_ADD, NIF_TIP | NIF_STATE | NIF_GUID, |_| {});
        // A Windows 95 structure: 152 bytes, a 64-unit tip, nothing after.
        bytes[HEADER..HEADER + 4].copy_from_slice(&152u32.to_le_bytes());
        let message = parse(&bytes).unwrap();
        assert_eq!(message.tip.as_deref(), Some(""));
        assert_eq!(message.hidden, None);
        assert_eq!(message.guid, None);
        assert!(parse(&bytes[..10]).is_none());
        assert!(parse(&[]).is_none());
    }

    #[test]
    fn clicks_are_packed_by_version() {
        assert_eq!(click_parameters(4, 7, 0x0202, 100, 20), ((20 << 16) | 100, (7 << 16) | 0x0202));
        assert_eq!(click_parameters(3, 7, 0x0202, 100, 20), (7, 0x0202));
        let (point, _) = click_parameters(4, 7, 0x0202, -5, 3);
        assert_eq!(point & 0xffff, 0xfffb, "negative coordinates on a left monitor");
    }
}
