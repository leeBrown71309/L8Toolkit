//! Where the widgets are, and what each request makes of it. Pure, unit tested.

use serde::Serialize;

use crate::settings::DesktopDisplayMode;

/// The same on every screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStage {
    pub shown: bool,
    /// Above the other windows.
    pub front: bool,
    pub editing: bool,
}

impl DesktopStage {
    /// Nothing asked: on the desktop, or away.
    pub fn resting(mode: DesktopDisplayMode) -> Self {
        Self { shown: mode == DesktopDisplayMode::Fixed, front: false, editing: false }
    }

    /// The shortcut. While arranging, it ends that first.
    pub fn toggled(self, mode: DesktopDisplayMode) -> Self {
        if self.editing {
            return Self::resting(mode);
        }
        let shown = !self.shown;
        Self { shown, front: shown && mode == DesktopDisplayMode::OnDemand, editing: false }
    }

    pub fn arranging() -> Self {
        Self { shown: true, front: true, editing: true }
    }

    /// "Done": on demand, the widgets stay in front to be looked at.
    pub fn arranged(mode: DesktopDisplayMode) -> Self {
        Self { shown: true, front: mode == DesktopDisplayMode::OnDemand, editing: false }
    }

    /// Something of this screen is on its desktop. `has_locked`: its layout
    /// holds a locked widget, which stays there whatever the shortcut does,
    /// in both modes; the others come and go.
    pub fn is_on_desktop(self, has_locked: bool) -> bool {
        self.shown || has_locked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXED: DesktopDisplayMode = DesktopDisplayMode::Fixed;
    const ON_DEMAND: DesktopDisplayMode = DesktopDisplayMode::OnDemand;

    #[test]
    fn fixed_widgets_never_pass_in_front_of_a_window() {
        let rest = DesktopStage::resting(FIXED);
        assert!(rest.shown && !rest.front);
        let hidden = rest.toggled(FIXED);
        assert!(!hidden.shown && !hidden.front);
        assert_eq!(hidden.toggled(FIXED), rest);
    }

    #[test]
    fn on_demand_widgets_come_in_front_then_leave() {
        let rest = DesktopStage::resting(ON_DEMAND);
        assert!(!rest.shown && !rest.front);
        let called = rest.toggled(ON_DEMAND);
        assert!(called.shown && called.front);
        assert_eq!(called.toggled(ON_DEMAND), rest);
    }

    #[test]
    fn arranging_happens_in_front_and_ends_where_the_mode_says() {
        assert!(DesktopStage::arranging().front);
        assert_eq!(DesktopStage::arranged(FIXED), DesktopStage::resting(FIXED));
        assert!(DesktopStage::arranged(ON_DEMAND).front, "still there to be looked at");
        assert_eq!(DesktopStage::arranging().toggled(ON_DEMAND), DesktopStage::resting(ON_DEMAND));
    }

    #[test]
    fn locked_widgets_stay_on_the_desktop_whatever_the_shortcut_does() {
        let rest = DesktopStage::resting(ON_DEMAND);
        assert!(rest.is_on_desktop(true) && !rest.is_on_desktop(false));
        assert!(rest
            .toggled(ON_DEMAND)
            .toggled(ON_DEMAND)
            .is_on_desktop(true));
        let hidden = DesktopStage::resting(FIXED).toggled(FIXED);
        assert!(
            hidden.is_on_desktop(true) && !hidden.is_on_desktop(false),
            "fixed, the others hide"
        );
    }
}
