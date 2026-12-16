import { FolderOpen, FolderSimple, type Icon, SignOut, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import { backend } from "../../../shared/backend";
import type { PopoverContent, StackEntry, StackFolder } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";
import { MenuGlyph, MenuItem, MenuShell } from "./dock-menu";
import { StackFan } from "./stack-fan";
import { useMemberHover } from "./use-member-hover";

type StackGroupContent = Extract<PopoverContent, { kind: "stackGroup" }>;

/** What floats above a group of stacks' small dock: a folder's fan, or its menu. */
export type StackPanel = { path: string; kind: "files"; entries: StackEntry[] | null } | { path: string; kind: "menu" };

type StackAction = "openFolder" | "removeFromGroup" | "removeStack";

const ACTIONS: { action: StackAction; icon: Icon; labelKey: MessageKey; danger?: boolean }[] = [
  { action: "openFolder", icon: FolderOpen, labelKey: "dockItem.openFolder" },
  { action: "removeFromGroup", icon: SignOut, labelKey: "dockMenu.removeFromGroup" },
  { action: "removeStack", icon: X, labelKey: "dockItem.removeStack", danger: true },
];

/** A folder's fan folds back down before it goes (keep with the stack's exit, popover.rs). */
const FAN_EXIT_MS = 420;

function failed(action: string) {
  return (error: unknown) => console.error(`Cannot ${action}`, error);
}

export interface StackPanelState {
  panel: StackPanel | null;
  /** The fan has risen (it mounts folded, then opens on the next frame). */
  fanOpen: boolean;
  /** The fan is folding back down before it goes. */
  leaving: boolean;
  toggleFiles: (path: string) => void;
  toggleMenu: (path: string) => void;
  close: () => void;
}

/**
 * What floats above a group of stacks: a click on a folder raises its fan (a
 * second click folds it back down), a right-click shows its menu (a second
 * one puts it away). `generation` resets it when the popover shows something else.
 */
export function useStackPanel(generation: number | null): StackPanelState {
  const [panel, setPanel] = useState<StackPanel | null>(null);
  const [fanOpen, setFanOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const leaveTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(leaveTimerRef.current);
    setPanel(null);
    setLeaving(false);
  }, [generation]);
  useEffect(() => () => window.clearTimeout(leaveTimerRef.current), []);

  const files = panel?.kind === "files" ? panel.entries : null;
  useEffect(() => {
    setFanOpen(false);
    if (!files) return;
    const timer = window.setTimeout(() => setFanOpen(true), 16);
    return () => window.clearTimeout(timer);
  }, [files]);

  const fold = useCallback(() => {
    setLeaving(true);
    window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      setLeaving(false);
      setPanel(null);
    }, FAN_EXIT_MS);
  }, []);

  const toggleFiles = useCallback(
    (path: string) => {
      const current = panelRef.current;
      if (current?.kind === "files" && current.path === path) return fold();
      window.clearTimeout(leaveTimerRef.current);
      setLeaving(false);
      setPanel({ path, kind: "files", entries: null });
      backend
        .dockStackEntries(path)
        .then((entries) => {
          // Files arriving after another folder was picked are not shown.
          setPanel((latest) => (latest?.kind === "files" && latest.path === path ? { path, kind: "files", entries } : latest));
        })
        .catch(failed("read the folder"));
    },
    [fold],
  );

  const toggleMenu = useCallback((path: string) => {
    window.clearTimeout(leaveTimerRef.current);
    setLeaving(false);
    setPanel((current) => (current?.kind === "menu" && current.path === path ? null : { path, kind: "menu" }));
  }, []);

  const close = useCallback(() => {
    if (panelRef.current?.kind === "files") return fold();
    setPanel(null);
  }, [fold]);

  return { panel, fanOpen, leaving, toggleFiles, toggleMenu, close };
}

interface FolderProps {
  stack: StackFolder;
  open: boolean;
  onHover: (path: string) => void;
  onToggleFiles: (path: string) => void;
  onToggleMenu: (path: string) => void;
}

function Folder({ stack, open, onHover, onToggleFiles, onToggleMenu }: FolderProps) {
  const icon = useShellIcon(stack.path);
  return (
    <button
      type="button"
      className="group-member"
      role="menuitem"
      data-menu-item=""
      data-menu-open={open || undefined}
      aria-label={stack.name}
      onPointerEnter={() => onHover(stack.path)}
      onClick={() => onToggleFiles(stack.path)}
      onContextMenu={(event) => {
        event.preventDefault();
        onToggleMenu(stack.path);
      }}
    >
      {icon ? (
        <img className="group-member__icon" src={icon} alt="" draggable={false} />
      ) : (
        <span className="group-member__icon group-member__icon--fallback" aria-hidden="true">
          <FolderSimple size={18} weight="fill" />
        </span>
      )}
    </button>
  );
}

interface StackGroupDockProps {
  content: StackGroupContent;
  shown: boolean;
  /** The path of the folder under the pointer, or null. */
  hovered: string | null;
  onHover: (path: string | null) => void;
  stackPanel: StackPanelState;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * A group of stacks as a small dock standing on the dock: its folders in a
 * row, under the name of the one the pointer rests on. What a folder opens
 * floats above it (see `StackGroupFloat`): its name stays meanwhile, so the
 * small dock keeps its height and nothing moves under the pointer.
 */
export function StackGroupDock({ content, shown, hovered, onHover, stackPanel, onClose }: StackGroupDockProps) {
  const { t } = useI18n();
  const { enterMember, areaProps } = useMemberHover(onHover);
  const named = content.stacks.find((stack) => stack.path === (hovered ?? stackPanel.panel?.path));
  const names = content.stacks.map((stack) => stack.name).join(", ");
  return (
    <MenuShell label={t("dockStackGroup.label", { names })} shown={shown} onClose={onClose} className="menu--group" grid>
      <div className="group-dock" {...areaProps}>
        {named && <div className="group-dock__label">{named.name}</div>}
        <div className="group-row">
          {content.stacks.map((stack) => (
            <Folder
              key={stack.path}
              stack={stack}
              open={stackPanel.panel?.path === stack.path}
              onHover={enterMember}
              onToggleFiles={stackPanel.toggleFiles}
              onToggleMenu={stackPanel.toggleMenu}
            />
          ))}
        </div>
      </div>
    </MenuShell>
  );
}

interface StackGroupFloatProps {
  content: StackGroupContent;
  shown: boolean;
  stackPanel: StackPanelState;
}

/** What floats above a group of stacks: the picked folder's fan, as a stack's on its own, or its menu. */
export function StackGroupFloat({ content, shown, stackPanel }: StackGroupFloatProps) {
  const { t } = useI18n();
  const { panel } = stackPanel;
  const stack = content.stacks.find((candidate) => candidate.path === panel?.path);
  if (!panel || !stack) return null;
  if (panel.kind === "files") {
    if (!panel.entries) return null;
    return (
      <StackFan
        content={{ kind: "stack", name: stack.name, path: stack.path, entries: panel.entries }}
        shown={stackPanel.fanOpen}
        leaving={stackPanel.leaving}
        onClose={stackPanel.close}
      />
    );
  }
  const run = (action: StackAction) => {
    backend.dockStackAction(stack.path, action).catch(failed("run the menu entry"));
  };
  return (
    <div className="float-card">
      <MenuShell label={stack.name} shown={shown} onClose={stackPanel.close}>
        <div className="menu-section__label menu-section__label--app">{stack.name}</div>
        {ACTIONS.map(({ action, icon, labelKey, danger }) => (
          <MenuItem
            key={action}
            icon={<MenuGlyph glyph={icon} />}
            label={t(labelKey)}
            tone={danger ? "danger" : undefined}
            onSelect={() => run(action)}
          />
        ))}
      </MenuShell>
    </div>
  );
}
