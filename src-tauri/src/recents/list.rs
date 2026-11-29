//! The Recents list itself, pure: pinned items first (in the order they
//! were pinned, never moved nor pushed out), then the others newest first,
//! no duplicates, bounded.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecentKind {
    Text,
    Image,
    Files,
}

/// How the item arrived.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecentOrigin {
    /// Copied with Ctrl+C (or a menu) in any app.
    Copy,
    /// A screen capture (Win+Shift+S, Print Screen, Snipping Tool...).
    Screenshot,
    /// Dropped on the notch (the shelf).
    Shelf,
}

/// An image kept in the Recents folder: full size and thumbnail.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredImage {
    /// File names inside the images folder.
    pub file: String,
    pub thumbnail: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentItem {
    pub id: String,
    pub kind: RecentKind,
    pub origin: RecentOrigin,
    pub created_at_ms: u64,
    /// Text items. Never written to disk in clear for sensitive items.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Sensitive text, encrypted for the Windows user (DPAPI, base64): only on disk.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protected_text: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<StoredImage>,
    /// Copied by a password manager: kept, never shown in clear.
    #[serde(default)]
    pub sensitive: bool,
    /// Executable of the app that copied ("bitwarden.exe").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_app: Option<String>,
    /// Identifies the content, to move a repeated copy up instead of adding it twice.
    pub fingerprint: u64,
    /// Kept at the head of the list, out of the limit, until unpinned.
    #[serde(default, skip_serializing_if = "is_false")]
    pub pinned: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// FNV-1a: stable across versions (unlike the std hasher), so fingerprints
/// saved by one version still match in the next.
pub fn fingerprint(kind: RecentKind, bytes: &[u8]) -> u64 {
    const OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let seed = [kind as u8];
    seed.iter().chain(bytes).fold(OFFSET, |hash, &byte| (hash ^ u64::from(byte)).wrapping_mul(PRIME))
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RecentList {
    items: Vec<RecentItem>,
}

impl RecentList {
    /// Pinned items go first whatever the saved order (a stable sort keeps
    /// the order inside each group).
    pub fn new(mut items: Vec<RecentItem>) -> Self {
        items.sort_by_key(|item| !item.pinned);
        RecentList { items }
    }

    /// Where unpinned items start: right after the pinned ones.
    fn pinned_count(&self) -> usize {
        self.items.iter().take_while(|item| item.pinned).count()
    }

    pub fn items(&self) -> &[RecentItem] {
        &self.items
    }

    pub fn get(&self, id: &str) -> Option<&RecentItem> {
        self.items.iter().find(|item| item.id == id)
    }

    /// Adds `item` on top of the unpinned ones. The same content already in
    /// the list is replaced (it moves up), unless it is pinned: the pinned
    /// copy stays where it is and `item` is not added. Returns what left the
    /// list (or never entered it), so its files can be deleted.
    pub fn push(&mut self, item: RecentItem, limit: usize) -> Vec<RecentItem> {
        let mut removed: Vec<RecentItem> = Vec::new();
        if let Some(index) = self.items.iter().position(|existing| existing.fingerprint == item.fingerprint) {
            if self.items[index].pinned {
                return vec![item];
            }
            removed.push(self.items.remove(index));
        }
        let top = self.pinned_count();
        self.items.insert(top, item);
        removed.extend(self.trim(limit));
        removed
    }

    /// Moves the item with this content to the top (a pinned one keeps its
    /// place). False when absent.
    pub fn promote_fingerprint(&mut self, fingerprint: u64, now_ms: u64) -> bool {
        match self.items.iter().position(|item| item.fingerprint == fingerprint) {
            Some(index) => {
                self.move_to_top(index, now_ms);
                true
            }
            None => false,
        }
    }

    /// Moves an item to the top (copied again from Recents); a pinned one keeps its place.
    pub fn promote(&mut self, id: &str, now_ms: u64) -> bool {
        match self.items.iter().position(|item| item.id == id) {
            Some(index) => {
                self.move_to_top(index, now_ms);
                true
            }
            None => false,
        }
    }

    fn move_to_top(&mut self, index: usize, now_ms: u64) {
        if self.items[index].pinned {
            return;
        }
        let mut item = self.items.remove(index);
        item.created_at_ms = now_ms;
        let top = self.pinned_count();
        self.items.insert(top, item);
    }

    /// Pins an item (after the pinned ones) or unpins it (on top of the
    /// others). False when absent or already in that state.
    pub fn set_pinned(&mut self, id: &str, pinned: bool) -> bool {
        let Some(index) = self.items.iter().position(|item| item.id == id) else {
            return false;
        };
        if self.items[index].pinned == pinned {
            return false;
        }
        let mut item = self.items.remove(index);
        item.pinned = pinned;
        let place = self.pinned_count();
        self.items.insert(place, item);
        true
    }

    pub fn remove(&mut self, id: &str) -> Option<RecentItem> {
        let index = self.items.iter().position(|item| item.id == id)?;
        Some(self.items.remove(index))
    }

    /// Removes every item matching `predicate`.
    pub fn remove_where(&mut self, predicate: impl Fn(&RecentItem) -> bool) -> Vec<RecentItem> {
        let (removed, kept) = std::mem::take(&mut self.items).into_iter().partition(|item| predicate(item));
        self.items = kept;
        removed
    }

    /// Keeps every pinned item and the `limit` newest others.
    pub fn trim(&mut self, limit: usize) -> Vec<RecentItem> {
        let keep = self.pinned_count() + limit;
        if self.items.len() <= keep {
            return Vec::new();
        }
        self.items.split_off(keep)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(id: &str, content: &str) -> RecentItem {
        RecentItem {
            id: id.to_string(),
            kind: RecentKind::Text,
            origin: RecentOrigin::Copy,
            created_at_ms: 0,
            text: Some(content.to_string()),
            protected_text: None,
            files: Vec::new(),
            image: None,
            sensitive: false,
            source_app: None,
            fingerprint: fingerprint(RecentKind::Text, content.as_bytes()),
            pinned: false,
        }
    }

    fn ids(list: &RecentList) -> Vec<&str> {
        list.items().iter().map(|item| item.id.as_str()).collect()
    }

    #[test]
    fn newest_first_and_bounded() {
        let mut list = RecentList::default();
        for (index, content) in ["a", "b", "c"].iter().enumerate() {
            list.push(text(&index.to_string(), content), 2);
        }
        assert_eq!(ids(&list), ["2", "1"]);
    }

    #[test]
    fn copying_the_same_content_moves_it_up() {
        let mut list = RecentList::default();
        list.push(text("1", "hello"), 10);
        list.push(text("2", "world"), 10);
        let removed = list.push(text("3", "hello"), 10);
        assert_eq!(ids(&list), ["3", "2"]);
        assert_eq!(removed.len(), 1, "the older copy leaves (its files can go)");
    }

    #[test]
    fn promote_moves_to_the_top_with_a_fresh_time() {
        let mut list = RecentList::new(vec![text("1", "a"), text("2", "b")]);
        assert!(list.promote("2", 99));
        assert_eq!(ids(&list), ["2", "1"]);
        assert_eq!(list.items()[0].created_at_ms, 99);
        assert!(!list.promote("missing", 1));
        assert!(list.promote_fingerprint(fingerprint(RecentKind::Text, b"a"), 5));
        assert_eq!(ids(&list), ["1", "2"]);
    }

    #[test]
    fn pinned_items_stay_first_in_pin_order_and_out_of_the_limit() {
        let mut list = RecentList::default();
        for (index, content) in ["a", "b", "c"].iter().enumerate() {
            list.push(text(&index.to_string(), content), 10);
        }
        assert_eq!(ids(&list), ["2", "1", "0"]);
        assert!(list.set_pinned("0", true));
        assert!(list.set_pinned("1", true));
        assert_eq!(ids(&list), ["0", "1", "2"], "pinned in the order they were pinned");

        let removed = list.push(text("3", "d"), 1);
        assert_eq!(ids(&list), ["0", "1", "3"], "new items go after the pins; the limit spares them");
        assert_eq!(removed.len(), 1);
    }

    #[test]
    fn pinned_items_never_move() {
        let mut list = RecentList::new(vec![text("1", "a"), text("2", "b")]);
        list.set_pinned("2", true);
        assert!(list.promote("2", 50));
        assert!(list.promote_fingerprint(fingerprint(RecentKind::Text, b"b"), 60));
        assert_eq!(ids(&list), ["2", "1"]);
        assert_eq!(list.items()[0].created_at_ms, 0, "a pinned item keeps its time");

        let duplicate = list.push(text("3", "b"), 10);
        assert_eq!(ids(&list), ["2", "1"], "copying a pinned content again does not add it");
        assert_eq!(duplicate[0].id, "3", "the new copy is handed back so its files can go");
    }

    #[test]
    fn unpinning_puts_the_item_on_top_of_the_others() {
        let mut list = RecentList::new(vec![text("1", "a"), text("2", "b"), text("3", "c")]);
        list.set_pinned("3", true);
        list.set_pinned("1", true);
        assert!(list.set_pinned("3", false));
        assert_eq!(ids(&list), ["1", "3", "2"]);
        assert!(!list.set_pinned("3", false), "already unpinned");
        assert!(!list.set_pinned("missing", true));
    }

    #[test]
    fn a_saved_list_is_put_back_in_order() {
        let mut pinned = text("p", "p");
        pinned.pinned = true;
        let list = RecentList::new(vec![text("1", "a"), pinned, text("2", "b")]);
        assert_eq!(ids(&list), ["p", "1", "2"]);
    }

    #[test]
    fn fingerprints_depend_on_the_kind() {
        assert_ne!(fingerprint(RecentKind::Text, b"x"), fingerprint(RecentKind::Files, b"x"));
        assert_eq!(fingerprint(RecentKind::Text, b"x"), fingerprint(RecentKind::Text, b"x"));
    }

    #[test]
    fn sensitive_text_is_never_serialized_in_clear_when_moved_to_protected() {
        let mut item = text("1", "secret");
        item.sensitive = true;
        item.protected_text = Some("ZW5j".to_string());
        item.text = None;
        let json = serde_json::to_string(&item).unwrap();
        assert!(!json.contains("secret"), "{json}");
    }
}
