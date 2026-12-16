//! The effects draw through a function of Windows that is not documented: a
//! Windows update may change it, and calling it would then crash the app. So
//! each Windows build is tried once, with a note written first: if the app
//! dies trying, the note is still there at the next start. Pure, unit tested.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    /// Being tried right now, or the app died trying.
    Trying,
    Works,
    Fails,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trial {
    /// The Windows build it was tried on.
    pub build: String,
    pub outcome: Outcome,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Plan {
    /// Known to work on this build.
    Go,
    /// Note it first, then try.
    Try,
    GiveUp,
}

/// `asked`: the user just turned an effect on, which is worth one more try.
pub fn plan(last: Option<&Trial>, build: &str, asked: bool) -> Plan {
    match last.filter(|trial| trial.build == build).map(|trial| trial.outcome) {
        Some(Outcome::Works) => Plan::Go,
        Some(Outcome::Trying | Outcome::Fails) if !asked => Plan::GiveUp,
        _ => Plan::Try,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trial(build: &str, outcome: Outcome) -> Option<Trial> {
        Some(Trial { build: build.to_string(), outcome })
    }

    #[test]
    fn each_windows_build_is_tried_once() {
        assert_eq!(plan(None, "26100.1", false), Plan::Try);
        assert_eq!(plan(trial("26100.1", Outcome::Works).as_ref(), "26100.1", false), Plan::Go);
        assert_eq!(plan(trial("26100.1", Outcome::Works).as_ref(), "26200.1", false), Plan::Try);
        assert_eq!(plan(trial("26100.1", Outcome::Fails).as_ref(), "26200.1", false), Plan::Try);
    }

    #[test]
    fn a_crash_while_trying_is_not_repeated_at_each_start() {
        assert_eq!(plan(trial("26100.1", Outcome::Trying).as_ref(), "26100.1", false), Plan::GiveUp);
        assert_eq!(plan(trial("26100.1", Outcome::Fails).as_ref(), "26100.1", false), Plan::GiveUp);
    }

    #[test]
    fn turning_it_on_again_tries_again() {
        assert_eq!(plan(trial("26100.1", Outcome::Trying).as_ref(), "26100.1", true), Plan::Try);
    }
}
