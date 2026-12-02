import { useEffect, useRef } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { GroupMember, MemberMenu, PopoverContent } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";
import { MenuShell } from "./dock-menu";
import { DockPreviews } from "./dock-previews";

type GroupContent = Extract<PopoverContent, { kind: "group" }>;

/** At most this many window dots under a member's icon. */
const MAX_WINDOW_DOTS = 3;
/** Leaving the small dock, its previews stay this long: the pointer is on its way up to them. */
const LEAVE_GRACE_MS = 160;

interface MemberProps {
  member: GroupMember;
  /** Its menu is open above the row. */
  menuOpen: boolean;
  onHover: (id: string) => void;
  onCloseMenu: () => void;
  onClose: () => void;
}

function Member({ member, menuOpen, onHover, onCloseMenu, onClose }: MemberProps) {
  const icon = useShellIcon(member.app.executable);
  const windows = member.windows.length;
  const activate = () => {
    backend.dockActivate(member.app.id).catch((error: unknown) => console.error("Cannot switch to the app", error));
    onClose();
  };
  return (
    <button
      type="button"
      className="group-member"
      role="menuitem"
      data-menu-item=""
      data-active={member.active}
      data-running={windows > 0}
      data-menu-open={menuOpen || undefined}
      aria-label={member.app.name}
      onPointerEnter={() => onHover(member.app.id)}
      onClick={activate}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        backend.dockNewWindow(member.app.id).catch((error: unknown) => console.error("Cannot open a new window", error));
        onClose();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        // A second right-click puts its menu away.
        if (menuOpen) return onCloseMenu();
        backend.dockMemberMenu(member.app.id).catch((error: unknown) => console.error("Cannot open the menu", error));
      }}
    >
      {icon ? (
        <img className="group-member__icon" src={icon} alt="" draggable={false} />
      ) : (
        <span className="group-member__icon group-member__icon--fallback" aria-hidden="true">
          {member.app.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      {windows > 0 && (
        <span className="group-member__dots" aria-hidden="true">
          {Array.from({ length: Math.min(windows, MAX_WINDOW_DOTS) }, (_, index) => (
            <span key={index} className="group-member__dot" />
          ))}
        </span>
      )}
    </button>
  );
}

interface GroupDockProps {
  content: GroupContent;
  shown: boolean;
  /** The app whose previews show above the row, or null. */
  hovered: string | null;
  onHover: (id: string | null) => void;
  /** An app's own menu, open above the row (the small dock stays). */
  memberMenu: MemberMenu | null;
  onCloseMemberMenu: () => void;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * A group's apps as a small dock standing on the dock: their icons in a row,
 * with dots for their open windows. Resting on one shows its previews above
 * the row, inside the same small dock. Click switches to the app (or opens
 * it), middle click opens a new window, Escape closes.
 */
export function GroupDock({ content, shown, hovered, onHover, memberMenu, onCloseMemberMenu, onClose }: GroupDockProps) {
  const { t } = useI18n();
  const leaveTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(leaveTimerRef.current), []);
  const member = content.members.find((candidate) => candidate.app.id === hovered);
  const names = content.members.map((candidate) => candidate.app.name).join(", ");

  const hover = (id: string) => {
    window.clearTimeout(leaveTimerRef.current);
    onHover(id);
  };

  return (
    <MenuShell label={t("dockGroup.label", { names })} shown={shown} onClose={onClose} className="menu--group" grid>
      <div
        className="group-dock"
        onPointerEnter={() => window.clearTimeout(leaveTimerRef.current)}
        onPointerLeave={() => {
          window.clearTimeout(leaveTimerRef.current);
          leaveTimerRef.current = window.setTimeout(() => onHover(null), LEAVE_GRACE_MS);
        }}
      >
        {/* While an app's menu floats above, its previews stay away. */}
        {!memberMenu && member && member.windows.length > 0 && (
          <DockPreviews
            content={{ kind: "previews", app: member.app, windows: member.windows, maxWidth: content.maxWidth }}
          />
        )}
        {/* No window to preview: the app's name instead, as the dock's own icons do. */}
        {!memberMenu && member && member.windows.length === 0 && <div className="group-dock__label">{member.app.name}</div>}
        <div className="group-row">
          {content.members.map((candidate) => (
            <Member
              key={candidate.app.id}
              member={candidate}
              menuOpen={memberMenu?.app.id === candidate.app.id}
              onHover={hover}
              onCloseMenu={onCloseMemberMenu}
              onClose={() => onClose(false)}
            />
          ))}
        </div>
      </div>
    </MenuShell>
  );
}
