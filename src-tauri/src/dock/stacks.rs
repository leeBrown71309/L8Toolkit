//! Stacks: a folder kept in the dock whose latest files open in a fan above
//! its icon, so a Downloads folder is one click from its newest file.

use std::fs;
use std::path::{Component, Path};
use std::time::SystemTime;

use serde::Serialize;

use crate::settings::StackFolder;

/// How many files the fan shows.
pub const STACK_ENTRIES: usize = 10;

/// One file or folder of a stack, ready for the page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StackEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

/// Windows' "hidden" and "system" attributes: such entries are not shown.
#[cfg(windows)]
pub fn is_hidden(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    metadata.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
pub fn is_hidden(_metadata: &fs::Metadata) -> bool {
    false
}

/// The folder's `limit` most recently modified entries, newest first. Hidden
/// entries, dot files and `desktop.ini` are left out. A folder that cannot be
/// read gives an empty list (the fan then offers only to open the folder).
pub fn recent_entries(folder: &Path, limit: usize) -> Vec<StackEntry> {
    let Ok(reader) = fs::read_dir(folder) else {
        return Vec::new();
    };
    let mut entries: Vec<(SystemTime, StackEntry)> = reader
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            if is_hidden(&metadata) {
                return None;
            }
            let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            let path = entry.path().to_string_lossy().into_owned();
            Some((modified, StackEntry { name, path, is_dir: metadata.is_dir() }))
        })
        .collect();
    entries.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.to_lowercase().cmp(&b.1.name.to_lowercase())));
    entries.into_iter().take(limit).map(|(_, entry)| entry).collect()
}

/// True when `path` is the folder itself or something inside it: what a stack
/// may open (the page cannot ask the dock to open anything else).
pub fn is_within(folder: &str, path: &str) -> bool {
    let (folder, path) = (Path::new(folder), Path::new(path));
    // `..` could climb out of the folder after starting inside it.
    if path.components().any(|part| matches!(part, Component::ParentDir)) {
        return false;
    }
    path == folder || path.starts_with(folder)
}

/// How the row names a stack (`stack:<folder>`) and a group of stacks (`stackgroup:<id>`).
pub const STACK_KEY_PREFIX: &str = "stack:";
pub const STACK_GROUP_PREFIX: &str = "stackgroup:";

/// The stacks once the user has put them in a new order: `keys` are the
/// row's items (a stack, or a whole group, whose folders stay together).
/// Stacks the order does not mention are kept after.
pub fn apply_stack_order(stacks: &[StackFolder], keys: &[String]) -> Vec<StackFolder> {
    let mut next: Vec<StackFolder> = Vec::with_capacity(stacks.len());
    for key in keys {
        if let Some(group) = key.strip_prefix(STACK_GROUP_PREFIX) {
            next.extend(stacks.iter().filter(|stack| stack.group.as_deref() == Some(group)).cloned());
        } else if let Some(path) = key.strip_prefix(STACK_KEY_PREFIX) {
            next.extend(stacks.iter().find(|stack| stack.path == path).cloned());
        }
    }
    for stack in stacks {
        if !next.iter().any(|kept| kept.path == stack.path) {
            next.push(stack.clone());
        }
    }
    next
}

/// Puts the stack `source` (its folder) in the group of `target` (a stack's
/// key, which then forms a group with it, or a group's key). A group holds at
/// most `most` stacks; its stacks stay side by side. Returns whether anything changed.
pub fn group_stacks(stacks: &mut Vec<StackFolder>, source: &str, target: &str, most: usize) -> bool {
    let Some(source_index) = stacks.iter().position(|stack| stack.path == source) else {
        return false;
    };
    let group = if let Some(group) = target.strip_prefix(STACK_GROUP_PREFIX) {
        if !stacks.iter().any(|stack| stack.group.as_deref() == Some(group)) {
            return false;
        }
        group.to_string()
    } else if let Some(path) = target.strip_prefix(STACK_KEY_PREFIX) {
        if path == source {
            return false;
        }
        let Some(target_index) = stacks.iter().position(|stack| stack.path == path) else {
            return false;
        };
        stacks[target_index].group.clone().unwrap_or_else(super::apps::new_group_id)
    } else {
        return false;
    };
    let size = stacks.iter().filter(|stack| stack.group.as_deref() == Some(group.as_str())).count();
    if size >= most && stacks[source_index].group.as_deref() != Some(group.as_str()) {
        return false;
    }
    if let Some(path) = target.strip_prefix(STACK_KEY_PREFIX) {
        for stack in stacks.iter_mut().filter(|stack| stack.path == path) {
            stack.group = Some(group.clone());
        }
    }
    let mut moved = stacks.remove(source_index);
    moved.group = Some(group.clone());
    let after = stacks
        .iter()
        .rposition(|stack| stack.group.as_deref() == Some(group.as_str()))
        .map_or(stacks.len(), |at| at + 1);
    stacks.insert(after, moved);
    true
}

/// Breaks a group of stacks up.
pub fn ungroup_stacks(stacks: &mut [StackFolder], group: &str) -> bool {
    let mut changed = false;
    for stack in stacks.iter_mut().filter(|stack| stack.group.as_deref() == Some(group)) {
        stack.group = None;
        changed = true;
    }
    changed
}

/// Takes a stack out of its group (the group goes if it was the second to last).
pub fn leave_stack_group(stacks: &mut [StackFolder], path: &str) -> bool {
    let Some(group) = stacks.iter().find(|stack| stack.path == path).and_then(|stack| stack.group.clone()) else {
        return false;
    };
    if stacks.iter().filter(|stack| stack.group.as_deref() == Some(group.as_str())).count() <= 2 {
        return ungroup_stacks(stacks, &group);
    }
    for stack in stacks.iter_mut().filter(|stack| stack.path == path) {
        stack.group = None;
    }
    true
}

#[cfg(test)]
mod tests {
    use std::fs::File;
    use std::time::Duration;

    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let folder = std::env::temp_dir().join(format!("l8-stack-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).expect("a scratch folder");
        folder
    }

    fn touch(folder: &Path, name: &str, age_seconds: u64) {
        let file = File::create(folder.join(name)).expect("a file");
        file.set_modified(SystemTime::now() - Duration::from_secs(age_seconds)).expect("a modification time");
    }

    #[test]
    fn the_newest_entries_come_first_and_the_list_is_capped() {
        let folder = scratch("order");
        touch(&folder, "old.txt", 300);
        touch(&folder, "new.txt", 10);
        touch(&folder, "middle.txt", 100);
        let names: Vec<String> = recent_entries(&folder, 2).into_iter().map(|entry| entry.name).collect();
        assert_eq!(names, ["new.txt", "middle.txt"]);
        let _ = fs::remove_dir_all(&folder);
    }

    #[test]
    fn dot_files_and_desktop_ini_are_left_out_and_folders_are_marked() {
        let folder = scratch("hidden");
        touch(&folder, ".secret", 1);
        touch(&folder, "desktop.ini", 1);
        touch(&folder, "report.pdf", 5);
        fs::create_dir(folder.join("Projects")).expect("a sub folder");
        let entries = recent_entries(&folder, STACK_ENTRIES);
        let names: Vec<&str> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert!(!names.contains(&".secret") && !names.contains(&"desktop.ini"));
        assert!(entries.iter().any(|entry| entry.name == "Projects" && entry.is_dir));
        assert!(entries.iter().any(|entry| entry.name == "report.pdf" && !entry.is_dir));
        let _ = fs::remove_dir_all(&folder);
    }

    fn stack(path: &str) -> StackFolder {
        StackFolder::new(path, path)
    }

    fn paths(stacks: &[StackFolder]) -> Vec<&str> {
        stacks.iter().map(|stack| stack.path.as_str()).collect()
    }

    #[test]
    fn dropping_a_stack_on_another_groups_them_side_by_side() {
        let mut stacks = vec![stack("a"), stack("b"), stack("c")];
        assert!(group_stacks(&mut stacks, "a", "stack:c", 5));
        assert_eq!(paths(&stacks), ["b", "c", "a"]);
        assert!(stacks[1].group.is_some() && stacks[1].group == stacks[2].group);
    }

    #[test]
    fn a_stack_joins_a_group_unless_it_is_full() {
        let mut stacks = vec![stack("a"), stack("b"), stack("c")];
        group_stacks(&mut stacks, "a", "stack:b", 2);
        let group = stacks.iter().find_map(|stack| stack.group.clone()).expect("a group");
        assert!(!group_stacks(&mut stacks, "c", &format!("stackgroup:{group}"), 2));
        assert!(group_stacks(&mut stacks, "c", &format!("stackgroup:{group}"), 5));
        assert!(stacks.iter().all(|stack| stack.group.as_deref() == Some(group.as_str())));
    }

    #[test]
    fn grouping_refuses_a_stack_with_itself_and_unknown_ones() {
        let mut stacks = vec![stack("a"), stack("b")];
        assert!(!group_stacks(&mut stacks, "a", "stack:a", 5));
        assert!(!group_stacks(&mut stacks, "z", "stack:a", 5));
        assert!(!group_stacks(&mut stacks, "a", "stackgroup:nope", 5));
        assert!(!group_stacks(&mut stacks, "a", "b", 5), "a key, not a bare folder");
    }

    #[test]
    fn a_new_order_moves_groups_as_blocks() {
        let mut stacks = vec![stack("a"), stack("b"), stack("c")];
        group_stacks(&mut stacks, "a", "stack:b", 5);
        let group = stacks.iter().find_map(|stack| stack.group.clone()).expect("a group");
        let keys = vec!["stack:c".to_string(), format!("stackgroup:{group}")];
        assert_eq!(paths(&apply_stack_order(&stacks, &keys)), ["c", "b", "a"]);
    }

    #[test]
    fn leaving_and_ungrouping_free_the_stacks() {
        let mut stacks = vec![stack("a"), stack("b"), stack("c")];
        group_stacks(&mut stacks, "a", "stack:b", 5);
        group_stacks(&mut stacks, "c", "stack:b", 5);
        assert!(leave_stack_group(&mut stacks, "c"));
        assert_eq!(stacks.iter().filter(|stack| stack.group.is_some()).count(), 2);
        let group = stacks.iter().find_map(|stack| stack.group.clone()).expect("a group");
        assert!(ungroup_stacks(&mut stacks, &group));
        assert!(stacks.iter().all(|stack| stack.group.is_none()));
    }

    #[test]
    fn a_missing_folder_gives_an_empty_list() {
        assert!(recent_entries(Path::new("Z:\\no\\such\\folder"), 5).is_empty());
    }

    #[test]
    fn only_the_folder_and_what_is_inside_it_may_be_opened() {
        assert!(is_within("C:\\Users\\me\\Downloads", "C:\\Users\\me\\Downloads"));
        assert!(is_within("C:\\Users\\me\\Downloads", "C:\\Users\\me\\Downloads\\a.pdf"));
        assert!(!is_within("C:\\Users\\me\\Downloads", "C:\\Users\\me\\Documents\\a.pdf"));
        assert!(!is_within("C:\\Users\\me\\Downloads", "C:\\Users\\me\\Downloads2\\a.pdf"));
        assert!(!is_within("C:\\Users\\me\\Downloads", "C:\\Users\\me\\Downloads\\..\\Documents\\a.pdf"));
    }
}
