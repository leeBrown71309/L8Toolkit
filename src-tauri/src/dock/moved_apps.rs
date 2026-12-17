//! Where a pinned app went after an update.
//!
//! Some apps install each version in a folder of its own and delete the old
//! one, so a pin pointing at the old executable shows a letter instead of
//! the icon and launches nothing:
//! - Store (MSIX) apps: `…\WindowsApps\Claude_6.2.0.0_x64__pzs8sxrjxfjjc\app\claude.exe`;
//! - Squirrel apps (Discord, Slack…): `…\Discord\app-1.0.9001\Discord.exe`.
//!
//! The same file is looked for in the app's current folder. Pure: the
//! system's answers come in as functions, so it is unit tested.

use std::path::Path;

const STORE_FOLDER: &str = "\\windowsapps\\";
const SQUIRREL_PREFIX: &str = "app-";

/// What the dock asks the system.
pub struct Lookups<'a> {
    /// The folder of the installed package of a family (`Name_PublisherId`).
    pub package_location: &'a dyn Fn(&str) -> Option<String>,
    /// The names of the folders in a folder.
    pub folders_in: &'a dyn Fn(&Path) -> Vec<String>,
    pub exists: &'a dyn Fn(&Path) -> bool,
}

/// The executable's path now, when it moved; None when it did not, or cannot be found.
pub fn moved_to(path: &str, lookups: &Lookups) -> Option<String> {
    if (lookups.exists)(Path::new(path)) {
        return None;
    }
    store_app(path, lookups).or_else(|| squirrel_app(path, lookups)).filter(|found| found != path)
}

/// `…\WindowsApps\Name_Version_Arch_Resource_Publisher\rest` → the package's folder now, then `rest`.
fn store_app(path: &str, lookups: &Lookups) -> Option<String> {
    let start = path.to_lowercase().find(STORE_FOLDER)? + STORE_FOLDER.len();
    let (folder, rest) = path[start..].split_once('\\')?;
    // Package names have no '_': the parts are fixed.
    let parts: Vec<&str> = folder.split('_').collect();
    let [name, _version, _arch, _resource, publisher] = parts.as_slice() else {
        return None;
    };
    let location = (lookups.package_location)(&format!("{name}_{publisher}"))?;
    let found = format!("{}\\{rest}", location.trim_end_matches('\\'));
    (lookups.exists)(Path::new(&found)).then_some(found)
}

/// `…\Discord\app-1.0.9001\Discord.exe` → the newest `app-<version>` beside it holding the same file.
fn squirrel_app(path: &str, lookups: &Lookups) -> Option<String> {
    let segments: Vec<&str> = path.split('\\').collect();
    let at = segments.iter().position(|segment| version_of(segment).is_some())?;
    let parent = segments[..at].join("\\");
    let rest = segments[at + 1..].join("\\");
    let mut versions: Vec<(Vec<u64>, String)> = (lookups.folders_in)(Path::new(&parent))
        .into_iter()
        .filter_map(|folder| Some((version_of(&folder)?, folder)))
        .collect();
    versions.sort_by(|left, right| right.0.cmp(&left.0));
    versions
        .into_iter()
        .map(|(_, folder)| format!("{parent}\\{folder}\\{rest}"))
        .find(|found| (lookups.exists)(Path::new(found)))
}

/// `app-1.0.9001` → [1, 0, 9001].
fn version_of(folder: &str) -> Option<Vec<u64>> {
    let digits = folder
        .get(..SQUIRREL_PREFIX.len())?
        .eq_ignore_ascii_case(SQUIRREL_PREFIX)
        .then(|| &folder[SQUIRREL_PREFIX.len()..])?;
    digits.split('.').map(|part| part.parse().ok()).collect::<Option<Vec<u64>>>().filter(|parts| !parts.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD_CLAUDE: &str = r"C:\Program Files\WindowsApps\Claude_6.28899.6.0_x64__pzs8sxrjxfjjc\app\claude.exe";
    const NEW_CLAUDE: &str = r"C:\Program Files\WindowsApps\Claude_19.28495.1.0_x64__pzs8sxrjxfjjc\app\claude.exe";

    fn in_list<'a>(existing: &'a [&'a str]) -> impl Fn(&Path) -> bool + 'a {
        move |path| existing.iter().any(|known| Path::new(known) == path)
    }

    #[test]
    fn a_store_app_is_found_in_its_package_folder_after_an_update() {
        let package = |family: &str| {
            (family == "Claude_pzs8sxrjxfjjc")
                .then(|| r"C:\Program Files\WindowsApps\Claude_19.28495.1.0_x64__pzs8sxrjxfjjc".to_string())
        };
        let existing = [NEW_CLAUDE];
        let exists = in_list(&existing);
        let lookups = Lookups { package_location: &package, folders_in: &|_| Vec::new(), exists: &exists };
        assert_eq!(moved_to(OLD_CLAUDE, &lookups).as_deref(), Some(NEW_CLAUDE));
        assert_eq!(moved_to(NEW_CLAUDE, &lookups), None, "still there: nothing to do");
    }

    #[test]
    fn a_squirrel_app_takes_the_newest_version_holding_the_same_file() {
        let old = r"C:\Users\me\AppData\Local\Discord\app-1.0.9001\Discord.exe";
        let newest = r"C:\Users\me\AppData\Local\Discord\app-1.0.10010\Discord.exe";
        let folders = |parent: &Path| {
            assert_eq!(parent, Path::new(r"C:\Users\me\AppData\Local\Discord"));
            ["app-1.0.9002", "packages", "app-1.0.10010", "app-1.0.10011"].map(String::from).to_vec()
        };
        // 1.0.10011 is still being installed: its executable is not there yet.
        let existing = [newest, r"C:\Users\me\AppData\Local\Discord\app-1.0.9002\Discord.exe"];
        let exists = in_list(&existing);
        let lookups = Lookups { package_location: &|_| None, folders_in: &folders, exists: &exists };
        assert_eq!(moved_to(old, &lookups).as_deref(), Some(newest));
    }

    #[test]
    fn an_app_gone_for_good_stays_as_it_was() {
        let exists = in_list(&[]);
        let lookups = Lookups { package_location: &|_| None, folders_in: &|_| Vec::new(), exists: &exists };
        assert_eq!(moved_to(OLD_CLAUDE, &lookups), None);
        assert_eq!(moved_to(r"C:\Tools\gone.exe", &lookups), None);
    }

    #[test]
    fn only_version_folders_count() {
        assert_eq!(version_of("app-1.0.9001"), Some(vec![1, 0, 9001]));
        assert_eq!(version_of("App-2"), Some(vec![2]));
        assert_eq!(version_of("app-"), None);
        assert_eq!(version_of("app-beta"), None);
        assert_eq!(version_of("apps"), None);
    }
}
