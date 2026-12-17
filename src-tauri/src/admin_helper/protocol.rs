//! What the app and its administrator helper say to each other: one JSON
//! object per line, each way on a pipe of its own. Pure, unit tested.
//!
//! The helper sees every key typed in an administrator's window, and passes
//! on only what the app reacts to (the Windows, volume and modifier keys):
//! any other key goes as "a key", with no name and no code, so that what is
//! typed there never leaves the helper.

use std::io::{self, Write};

use serde::{Deserialize, Serialize};

use crate::platform::{HookEvent, HookKey, KeyStroke, KeyVerdict, PressedModifiers};
use crate::window_effects::{EffectOptions, IconTarget};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WireKey {
    Windows,
    Shift,
    Control,
    Alt,
    VolumeUp,
    VolumeDown,
    VolumeMute,
    /// Any other key, which one untold.
    Other,
}

/// A key as the helper passes it on, with the modifiers held before it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireStroke {
    pub key: WireKey,
    /// The system's code for the key: 0 for `Other`.
    pub code: u32,
    pub down: bool,
    pub already_down: bool,
    pub simulated: bool,
    pub modifiers: WireModifiers,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireModifiers {
    pub shift: bool,
    pub control: bool,
    pub alt: bool,
    pub windows: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WireVerdict {
    Pass,
    PassMasked,
    Swallow,
}

/// From the helper to the app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ToApp {
    /// A key typed in an administrator's window: what becomes of it?
    Key { id: u64, stroke: WireStroke },
    /// Where an administrator's window goes when minimised (the genie).
    IconOf { id: u64, window: isize },
    /// Is a fullscreen app in front (the effects leave windows alone)?
    Paused { id: u64 },
}

/// From the app to the helper.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ToHelper {
    Verdict {
        id: u64,
        verdict: WireVerdict,
    },
    Icon {
        id: u64,
        target: Option<IconTarget>,
    },
    Paused {
        id: u64,
        paused: bool,
    },
    /// Brings an administrator's window forward (out of its icon with the genie).
    Restore {
        window: isize,
    },
    /// Minimises an administrator's window (into its icon with the genie).
    Minimize {
        window: isize,
    },
    /// The window effects to play on administrators' windows; none: off.
    Effects {
        options: Option<WireEffects>,
    },
    /// The app stops, or no longer wants the helper.
    Quit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireEffects {
    pub genie: bool,
    pub wobble: bool,
    pub genie_duration_ms: u64,
}

impl From<EffectOptions> for WireEffects {
    fn from(options: EffectOptions) -> Self {
        Self {
            genie: options.genie,
            wobble: options.wobble,
            genie_duration_ms: options.genie_duration.as_millis() as u64,
        }
    }
}

impl From<WireEffects> for EffectOptions {
    fn from(wire: WireEffects) -> Self {
        Self {
            genie: wire.genie,
            wobble: wire.wobble,
            genie_duration: std::time::Duration::from_millis(wire.genie_duration_ms),
        }
    }
}

/// What the helper passes on of a key: anything the app does not react to loses its name.
pub fn wire_stroke(stroke: &KeyStroke, modifiers: PressedModifiers) -> WireStroke {
    let key = match stroke.event.key {
        HookKey::Windows => WireKey::Windows,
        HookKey::Shift => WireKey::Shift,
        HookKey::Control => WireKey::Control,
        HookKey::Alt => WireKey::Alt,
        HookKey::VolumeUp => WireKey::VolumeUp,
        HookKey::VolumeDown => WireKey::VolumeDown,
        HookKey::VolumeMute => WireKey::VolumeMute,
        _ => WireKey::Other,
    };
    WireStroke {
        key,
        code: if key == WireKey::Other { 0 } else { stroke.code },
        down: stroke.event.down,
        already_down: stroke.already_down,
        simulated: stroke.simulated,
        modifiers: WireModifiers {
            shift: modifiers.shift,
            control: modifiers.control,
            alt: modifiers.alt,
            windows: modifiers.windows,
        },
    }
}

/// The key as the app's handlers expect it.
pub fn local_stroke(wire: &WireStroke) -> (KeyStroke, PressedModifiers) {
    let key = match wire.key {
        WireKey::Windows => HookKey::Windows,
        WireKey::Shift => HookKey::Shift,
        WireKey::Control => HookKey::Control,
        WireKey::Alt => HookKey::Alt,
        WireKey::VolumeUp => HookKey::VolumeUp,
        WireKey::VolumeDown => HookKey::VolumeDown,
        WireKey::VolumeMute => HookKey::VolumeMute,
        WireKey::Other => HookKey::Other,
    };
    let stroke = KeyStroke {
        event: HookEvent { key, down: wire.down },
        code: wire.code,
        already_down: wire.already_down,
        simulated: wire.simulated,
    };
    let WireModifiers { shift, control, alt, windows } = wire.modifiers;
    (stroke, PressedModifiers { shift, control, alt, windows })
}

impl From<KeyVerdict> for WireVerdict {
    fn from(verdict: KeyVerdict) -> Self {
        match verdict {
            KeyVerdict::Pass => Self::Pass,
            KeyVerdict::PassMasked => Self::PassMasked,
            KeyVerdict::Swallow => Self::Swallow,
        }
    }
}

impl From<WireVerdict> for KeyVerdict {
    fn from(verdict: WireVerdict) -> Self {
        match verdict {
            WireVerdict::Pass => Self::Pass,
            WireVerdict::PassMasked => Self::PassMasked,
            WireVerdict::Swallow => Self::Swallow,
        }
    }
}

/// One message, on its own line.
pub fn send<T: Serialize>(writer: &mut impl Write, message: &T) -> io::Result<()> {
    let mut line = serde_json::to_string(message).map_err(io::Error::other)?;
    line.push('\n');
    writer.write_all(line.as_bytes())?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stroke(key: HookKey, code: u32) -> KeyStroke {
        KeyStroke { event: HookEvent { key, down: true }, code, already_down: false, simulated: false }
    }

    #[test]
    fn letters_typed_in_an_administrators_window_are_never_passed_on() {
        let wire = wire_stroke(&stroke(HookKey::Letter('p'), 0x50), PressedModifiers::default());
        assert_eq!((wire.key, wire.code), (WireKey::Other, 0));
        let wire = wire_stroke(&stroke(HookKey::Space, 0x20), PressedModifiers::default());
        assert_eq!((wire.key, wire.code), (WireKey::Other, 0));
    }

    #[test]
    fn the_keys_the_app_reacts_to_keep_their_name_and_code() {
        let held = PressedModifiers { shift: true, ..Default::default() };
        let wire = wire_stroke(&stroke(HookKey::Windows, 0x5B), held);
        assert_eq!((wire.key, wire.code), (WireKey::Windows, 0x5B));
        let (back, modifiers) = local_stroke(&wire);
        assert_eq!(back, stroke(HookKey::Windows, 0x5B));
        assert_eq!(modifiers, held);
        assert_eq!(wire_stroke(&stroke(HookKey::VolumeUp, 0xAF), held).key, WireKey::VolumeUp);
    }

    #[test]
    fn messages_go_one_per_line_and_come_back_whole() {
        let mut buffer = Vec::new();
        let sent =
            ToHelper::Effects { options: Some(WireEffects { genie: true, wobble: false, genie_duration_ms: 330 }) };
        send(&mut buffer, &sent).unwrap();
        send(&mut buffer, &ToHelper::Quit).unwrap();
        let text = String::from_utf8(buffer).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(serde_json::from_str::<ToHelper>(lines[0]).unwrap(), sent);
        assert_eq!(serde_json::from_str::<ToHelper>(lines[1]).unwrap(), ToHelper::Quit);
        let asked: ToApp = serde_json::from_str(r#"{"type":"iconOf","id":7,"window":42}"#).unwrap();
        assert_eq!(asked, ToApp::IconOf { id: 7, window: 42 });
    }
}
