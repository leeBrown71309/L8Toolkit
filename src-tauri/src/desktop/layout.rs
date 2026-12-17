//! The widgets of each screen and where they stand on its grid, kept in a
//! file of their own: they change at every drag, the settings do not.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::json_file;

/// More would not fit on any screen.
const MAX_WIDGETS: usize = 60;
const MAX_GROUP_ITEMS: usize = 60;
const MAX_NAME_LENGTH: usize = 60;
/// A design, a font or a part, as the page names them.
const MAX_DESIGN_LENGTH: usize = 24;
/// More than a design has.
const MAX_PARTS: usize = 12;
/// Grid cells; the page checks what its screen really holds.
const MAX_CELL: u16 = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WidgetKind {
    Clock,
    Calendar,
    Weather,
    /// Processor, memory, graphics card, network.
    System,
    /// How full the drives are.
    Storage,
    Battery,
    Music,
    Lyrics,
    /// Apps, folders and files; they are only referred to, never moved.
    Group,
}

/// What each size means (how many cells) belongs to the page: see
/// `widget-kinds.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WidgetSize {
    #[default]
    Small,
    Medium,
    Wide,
    Large,
    Huge,
}

/// The clock's face, before widgets had designs: only read, see `sanitized`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FormerClockFace {
    Digits,
    Hands,
}

/// The design that took over from the clock with hands.
const DIAL_DESIGN: &str = "dial";

/// Something a group starts: an app, a folder or a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupItem {
    pub name: String,
    /// What is opened (a path, or a Store app's id).
    pub target: String,
    /// What its icon is read from, when it is not `target`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWidget {
    pub id: String,
    pub kind: WidgetKind,
    #[serde(default)]
    pub size: WidgetSize,
    pub column: u16,
    pub row: u16,
    /// Which of the kind's designs draws it, as named in `widget-kinds.ts`.
    /// Empty, or unknown to the page: the kind's first one.
    #[serde(default)]
    pub design: String,
    #[serde(default, skip_serializing)]
    pub face: Option<FormerClockFace>,
    /// Without its card, written on the wallpaper.
    #[serde(default)]
    pub bare: bool,
    /// Never moved, resized or removed by accident.
    #[serde(default)]
    pub locked: bool,
    /// One of the page's fonts; empty: the design's own.
    #[serde(default)]
    pub font: String,
    /// One of the page's colours, or a code of one's own (#rrggbb); empty: the design's own.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub color: String,
    /// What was switched on or off by hand (the date, the seconds...); the rest follows the design.
    #[serde(default)]
    pub parts: BTreeMap<String, bool>,
    /// A group's name.
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub items: Vec<GroupItem>,
}

/// A name of the page's own: short, in plain lowercase letters.
fn is_page_name(name: &str) -> bool {
    name.len() <= MAX_DESIGN_LENGTH && name.bytes().all(|byte| byte.is_ascii_lowercase() || byte == b'-')
}

/// A colour typed by the user: `#` and six hexadecimal digits.
fn is_color_code(color: &str) -> bool {
    color.len() == 7
        && color.starts_with('#')
        && color[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// Drops what cannot be shown and keeps the rest within bounds.
fn sanitized(mut widgets: Vec<DesktopWidget>) -> Vec<DesktopWidget> {
    let mut seen = HashSet::new();
    widgets.retain(|widget| !widget.id.is_empty() && seen.insert(widget.id.clone()));
    widgets.truncate(MAX_WIDGETS);
    for widget in &mut widgets {
        widget.column = widget.column.min(MAX_CELL);
        widget.row = widget.row.min(MAX_CELL);
        widget.name = widget.name.trim().chars().take(MAX_NAME_LENGTH).collect();
        let hands = widget.kind == WidgetKind::Clock && widget.face.take() == Some(FormerClockFace::Hands);
        // Hands only ever showed on the small clock.
        if hands && widget.size == WidgetSize::Small && widget.design.is_empty() {
            widget.design = DIAL_DESIGN.to_string();
        }
        if !is_page_name(&widget.design) {
            widget.design.clear();
        }
        if !is_page_name(&widget.font) {
            widget.font.clear();
        }
        if !is_page_name(&widget.color) && !is_color_code(&widget.color) {
            widget.color.clear();
        }
        widget.parts.retain(|part, _| !part.is_empty() && is_page_name(part));
        while widget.parts.len() > MAX_PARTS {
            widget.parts.pop_last();
        }
        if widget.kind != WidgetKind::Group {
            widget.items.clear();
        }
        let mut targets = HashSet::new();
        widget.items.retain(|item| !item.target.trim().is_empty() && targets.insert(item.target.to_lowercase()));
        widget.items.truncate(MAX_GROUP_ITEMS);
    }
    widgets
}

type Layouts = BTreeMap<String, Vec<DesktopWidget>>;

/// Owner of the layouts, one per screen. A screen that is unplugged keeps its own.
pub struct LayoutStore {
    path: PathBuf,
    layouts: Mutex<Layouts>,
}

impl LayoutStore {
    pub fn load(path: PathBuf) -> Self {
        let read: Layouts = json_file::read_or_default(&path);
        let layouts = read.into_iter().map(|(screen, widgets)| (screen, sanitized(widgets))).collect();
        Self { path, layouts: Mutex::new(layouts) }
    }

    fn layouts(&self) -> std::sync::MutexGuard<'_, Layouts> {
        self.layouts.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// None for a screen that never had widgets: the page proposes a first layout.
    pub fn get(&self, screen: &str) -> Option<Vec<DesktopWidget>> {
        self.layouts().get(screen).cloned()
    }

    pub fn set(&self, screen: &str, widgets: Vec<DesktopWidget>) -> Result<(), String> {
        let mut layouts = self.layouts();
        layouts.insert(screen.to_string(), sanitized(widgets));
        json_file::write_atomically(&self.path, &*layouts)
    }

    /// Some widget of this screen is locked (it may stay on the desktop, see `DesktopStage`).
    pub fn has_locked(&self, screen: &str) -> bool {
        self.layouts()
            .get(screen)
            .is_some_and(|widgets| widgets.iter().any(|widget| widget.locked))
    }

    /// Only what stands in a group can be opened from a desktop page.
    pub fn holds_target(&self, target: &str) -> bool {
        self.layouts().values().flatten().flat_map(|widget| &widget.items).any(|item| item.target == target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn group(id: &str, targets: &[&str]) -> DesktopWidget {
        DesktopWidget {
            id: id.to_string(),
            kind: WidgetKind::Group,
            size: WidgetSize::Medium,
            column: 1,
            row: 2,
            design: String::new(),
            face: None,
            bare: false,
            locked: false,
            font: String::new(),
            color: String::new(),
            parts: BTreeMap::new(),
            name: "  Work  ".to_string(),
            items: targets
                .iter()
                .map(|target| GroupItem { name: target.to_string(), target: target.to_string(), icon: None })
                .collect(),
        }
    }

    #[test]
    fn a_group_never_holds_the_same_app_twice() {
        let kept = sanitized(vec![group("g", &["C:\\A.lnk", "c:\\a.LNK", " ", "C:\\B.lnk"])]);
        let targets: Vec<&str> = kept[0].items.iter().map(|item| item.target.as_str()).collect();
        assert_eq!(targets, ["C:\\A.lnk", "C:\\B.lnk"]);
        assert_eq!(kept[0].name, "Work");
    }

    #[test]
    fn widgets_without_an_id_or_with_a_taken_one_are_dropped() {
        assert_eq!(sanitized(vec![group("g", &[]), group("g", &[]), group("", &[])]).len(), 1);
    }

    #[test]
    fn a_short_entry_reads_with_defaults() {
        let widget: DesktopWidget =
            serde_json::from_str(r#"{"id":"c","kind":"clock","column":0,"row":0}"#).expect("reads");
        assert_eq!((widget.size, widget.design.as_str(), widget.bare), (WidgetSize::Small, "", false));
        assert_eq!((widget.locked, widget.font.as_str(), widget.parts.len()), (false, "", 0));
    }

    #[test]
    fn a_lock_a_font_and_the_parts_are_kept_odd_names_are_not() {
        let entry = r#"{"id":"c","kind":"lyrics","column":0,"row":0,"locked":true,"font":"serif",
            "parts":{"date":false,"translation":true,"../x":true,"":true}}"#;
        let kept = sanitized(vec![serde_json::from_str(entry).expect("reads")]);
        assert!(kept[0].locked);
        assert_eq!(kept[0].font, "serif");
        let parts: Vec<(&str, bool)> = kept[0].parts.iter().map(|(part, shown)| (part.as_str(), *shown)).collect();
        assert_eq!(parts, [("date", false), ("translation", true)]);
        let odd: DesktopWidget =
            serde_json::from_str(r#"{"id":"c","kind":"clock","column":0,"row":0,"font":"url(x)"}"#).expect("reads");
        assert_eq!(sanitized(vec![odd])[0].font, "");
        let coloured: DesktopWidget =
            serde_json::from_str(r#"{"id":"c","kind":"clock","column":0,"row":0,"color":"mint"}"#)
                .expect("reads");
        assert_eq!(sanitized(vec![coloured])[0].color, "mint");
        let own: DesktopWidget = serde_json::from_str(
            r##"{"id":"c","kind":"clock","column":0,"row":0,"color":"#A1b2C3"}"##,
        )
        .expect("reads");
        assert_eq!(sanitized(vec![own])[0].color, "#A1b2C3");
        let odd: DesktopWidget = serde_json::from_str(
            r##"{"id":"c","kind":"clock","column":0,"row":0,"color":"#fff"}"##,
        )
        .expect("reads");
        assert_eq!(sanitized(vec![odd])[0].color, "");
    }

    #[test]
    fn a_clock_with_hands_keeps_them_as_its_design() {
        let read = |entry: &str| -> DesktopWidget { serde_json::from_str(entry).expect("reads") };
        let former = read(r#"{"id":"a","kind":"clock","size":"small","column":0,"row":0,"face":"hands"}"#);
        let wide = read(r#"{"id":"b","kind":"clock","size":"medium","column":0,"row":0,"face":"hands"}"#);
        let odd = read(r#"{"id":"c","kind":"weather","column":0,"row":0,"design":"../x"}"#);
        let kept = sanitized(vec![former, wide, odd]);
        let designs: Vec<&str> = kept.iter().map(|widget| widget.design.as_str()).collect();
        assert_eq!(designs, ["dial", "", ""]);
        assert!(!serde_json::to_string(&kept).expect("writes").contains("face"));
    }

    #[test]
    fn layouts_are_kept_per_screen_and_survive_a_restart() {
        let folder = std::env::temp_dir().join("l8-desktop-layout-test");
        let _ = std::fs::remove_dir_all(&folder);
        let path = folder.join("widgets.json");
        let store = LayoutStore::load(path.clone());
        assert!(store.get("primary").is_none(), "never arranged");
        store.set("primary", vec![group("g", &["C:\\A.lnk"])]).expect("saved");
        store.set("other", Vec::new()).expect("saved");

        let again = LayoutStore::load(path);
        assert_eq!(again.get("primary").map(|widgets| widgets.len()), Some(1));
        assert_eq!(again.get("other"), Some(Vec::new()), "emptied on purpose, not new");
        assert!(again.holds_target("C:\\A.lnk"));
        assert!(!again.holds_target("C:\\Windows\\System32\\cmd.exe"));
        let _ = std::fs::remove_dir_all(&folder);
    }
}
