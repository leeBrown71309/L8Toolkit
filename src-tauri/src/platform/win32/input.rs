use std::mem::size_of;

use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    VK_D, VK_LEFT, VK_LWIN, VK_R, VK_RIGHT, VK_S, VK_TAB, VK_V, VK_VOLUME_DOWN, VK_VOLUME_UP,
};

fn key_event(key: VIRTUAL_KEY, release: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                wScan: 0,
                dwFlags: if release { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

/// Presses Windows' own shortcut for `shortcut`.
pub fn send_system_shortcut(shortcut: crate::platform::SystemShortcut) -> Result<(), String> {
    use crate::platform::SystemShortcut;
    let keys: &[VIRTUAL_KEY] = match shortcut {
        SystemShortcut::StartMenu => &[VK_LWIN],
        SystemShortcut::Search => &[VK_LWIN, VK_S],
        SystemShortcut::Run => &[VK_LWIN, VK_R],
        SystemShortcut::ShowDesktop => &[VK_LWIN, VK_D],
        SystemShortcut::TaskView => &[VK_LWIN, VK_TAB],
        SystemShortcut::NewDesktop => &[VK_CONTROL, VK_LWIN, VK_D],
        SystemShortcut::PreviousDesktop => &[VK_CONTROL, VK_LWIN, VK_LEFT],
        SystemShortcut::NextDesktop => &[VK_CONTROL, VK_LWIN, VK_RIGHT],
    };
    let inputs: Vec<INPUT> = keys
        .iter()
        .map(|&key| key_event(key, false))
        .chain(keys.iter().rev().map(|&key| key_event(key, true)))
        .collect();
    // SAFETY: well-formed keyboard events, every press released in reverse order.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err(format!("Windows blocked the {shortcut:?} shortcut"))
    }
}

/// Presses the volume key `count` times: Windows changes the volume by its
/// own step and shows its own volume flyout, exactly as a keyboard's keys.
pub fn send_volume_steps(up: bool, count: u32) -> Result<(), String> {
    let key = if up { VK_VOLUME_UP } else { VK_VOLUME_DOWN };
    let inputs: Vec<INPUT> = (0..count).flat_map(|_| [key_event(key, false), key_event(key, true)]).collect();
    // SAFETY: well-formed keyboard events, every press released.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows blocked the volume keys".to_string())
    }
}

/// Presses Ctrl+V in whatever window currently has focus.
pub fn send_paste_shortcut() -> Result<(), String> {
    let inputs =
        [key_event(VK_CONTROL, false), key_event(VK_V, false), key_event(VK_V, true), key_event(VK_CONTROL, true)];
    // SAFETY: a fixed array of well-formed keyboard events.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows blocked the paste keystroke".to_string())
    }
}
