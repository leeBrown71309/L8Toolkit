//! What a monitor can do over DDC/CI, read from its capabilities string, and
//! the conversions between its raw values and the percentages the UI shows.
//! Pure, so it is unit tested without a monitor.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// MCCS (VESA Monitor Control Command Set) codes the widget uses.
pub const BRIGHTNESS: u8 = 0x10;
pub const CONTRAST: u8 = 0x12;
/// "Select color preset": sRGB, native, 5000 K, 6500 K...
pub const COLOR_PRESET: u8 = 0x14;
pub const INPUT_SOURCE: u8 = 0x60;
pub const VOLUME: u8 = 0x62;
pub const AUDIO_MUTE: u8 = 0x8D;
/// `AUDIO_MUTE` values.
pub const MUTE_ON: u32 = 1;
pub const MUTE_OFF: u32 = 2;

/// A setting the widget can change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Control {
    Brightness,
    Contrast,
    Volume,
    Mute,
    Input,
    ColorPreset,
}

impl Control {
    pub fn vcp_code(self) -> u8 {
        match self {
            Control::Brightness => BRIGHTNESS,
            Control::Contrast => CONTRAST,
            Control::Volume => VOLUME,
            Control::Mute => AUDIO_MUTE,
            Control::Input => INPUT_SOURCE,
            Control::ColorPreset => COLOR_PRESET,
        }
    }

    /// Settings shown as a 0-100 % slider (the others are choices).
    pub fn is_level(self) -> bool {
        matches!(self, Control::Brightness | Control::Contrast | Control::Volume)
    }
}

/// The VCP codes listed in a capabilities string, with their allowed values
/// when the monitor lists them: `vcp(10 12 60(0F 11 12) 62)` gives
/// `{0x10: [], 0x12: [], 0x60: [0x0F, 0x11, 0x12], 0x62: []}`.
pub fn parse_vcp_codes(capabilities: &str) -> BTreeMap<u8, Vec<u8>> {
    let mut codes = BTreeMap::new();
    let lower = capabilities.to_ascii_lowercase();
    // "vcp(" and not "vcpname(" (a later section with names of codes).
    let Some(start) = lower
        .match_indices("vcp(")
        .map(|(index, _)| index)
        .find(|&index| index == 0 || !lower.as_bytes()[index - 1].is_ascii_alphanumeric())
    else {
        return codes;
    };
    let mut depth = 0usize;
    let mut current: Option<u8> = None;
    let mut token = String::new();
    for character in capabilities[start + "vcp(".len()..].chars() {
        match character {
            '(' => {
                flush(&mut token, depth, &mut current, &mut codes);
                depth += 1;
            }
            ')' => {
                flush(&mut token, depth, &mut current, &mut codes);
                if depth == 0 {
                    break;
                }
                depth -= 1;
            }
            character if character.is_ascii_hexdigit() => token.push(character),
            _ => flush(&mut token, depth, &mut current, &mut codes),
        }
    }
    codes
}

/// Ends a hex token: a code at depth 0, one of its values inside parentheses.
fn flush(token: &mut String, depth: usize, current: &mut Option<u8>, codes: &mut BTreeMap<u8, Vec<u8>>) {
    if token.is_empty() {
        return;
    }
    let parsed = u8::from_str_radix(token, 16).ok();
    token.clear();
    let Some(value) = parsed else { return };
    if depth == 0 {
        codes.entry(value).or_default();
        *current = Some(value);
    } else if let Some(code) = current {
        codes.entry(*code).or_default().push(value);
    }
}

/// A raw value as a percentage of the monitor's maximum.
pub fn to_percent(raw: u32, maximum: u32) -> u8 {
    if maximum == 0 {
        return 0;
    }
    ((u64::from(raw.min(maximum)) * 100 + u64::from(maximum) / 2) / u64::from(maximum)) as u8
}

/// A percentage as a raw value: monitors do not all count from 0 to 100.
pub fn from_percent(percent: u8, maximum: u32) -> u32 {
    ((u64::from(percent.min(100)) * u64::from(maximum) + 50) / 100) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_codes_and_their_values() {
        let caps = "(prot(monitor)type(LCD)model(U2723QE)cmds(01 02 03 07 0C E3 F3)vcp(02 04 05 08 10 12 14(01 04 05 06 08 0B) \
                    16 18 1A 52 60(0F 11 12 1B) 62 8D(01 02) AA(01 02 04) D6(01 04 05))mswhql(1)mccs_ver(2.1))";
        let codes = parse_vcp_codes(caps);
        assert!(codes.contains_key(&BRIGHTNESS) && codes.contains_key(&CONTRAST) && codes.contains_key(&VOLUME));
        assert_eq!(codes[&INPUT_SOURCE], vec![0x0F, 0x11, 0x12, 0x1B]);
        assert_eq!(codes[&AUDIO_MUTE], vec![0x01, 0x02]);
        assert!(!codes.contains_key(&0x01), "commands (cmds) are not VCP codes");
    }

    #[test]
    fn tolerates_missing_spaces_and_case() {
        let codes = parse_vcp_codes("(VCP(10 12 60(11 12)62)vcpname(10(Brightness)))");
        assert_eq!(codes.keys().copied().collect::<Vec<_>>(), vec![0x10, 0x12, 0x60, 0x62]);
        assert!(parse_vcp_codes("(prot(monitor))").is_empty());
    }

    #[test]
    fn converts_between_raw_values_and_percentages() {
        assert_eq!(to_percent(49, 100), 49);
        assert_eq!(to_percent(128, 255), 50);
        assert_eq!(to_percent(5, 0), 0);
        assert_eq!(from_percent(50, 255), 128);
        assert_eq!(from_percent(100, 80), 80);
        assert_eq!(from_percent(150, 100), 100);
    }
}
