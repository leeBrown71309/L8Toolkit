import { File, FolderOpen, FolderSimple } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import { backend } from "../../../shared/backend";
import type { PopoverContent, StackEntry } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";
import { MenuShell } from "./dock-menu";

type StackContent = Extract<PopoverContent, { kind: "stack" }>;

/** The fan leans to the right, more with each file, up to this far (CSS px). */
const MAX_LEAN = 34;
const LEAN_PER_STEP = 0.9;

/** How far the file `position` places from the icon leans: a gentle curve, not a line. */
export function leanOf(position: number): number {
  return Math.min(MAX_LEAN, position * position * LEAN_PER_STEP);
}

function EntryIcon({ entry }: { entry: StackEntry }) {
  const icon = useShellIcon(entry.path);
  if (icon) return <img className="stack-pill__icon" src={icon} alt="" draggable={false} />;
  const Glyph = entry.isDir ? FolderSimple : File;
  return (
    <span className="stack-pill__icon stack-pill__icon--glyph" aria-hidden="true">
      <Glyph size={18} />
    </span>
  );
}

interface StackFanProps {
  content: StackContent;
  shown: boolean;
  /** The fan is closing: it folds back down, the top file first. */
  leaving: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * A stack's files in a fan above its icon: the newest next to the icon, the
 * others rising and leaning away, and "Open folder" at the top. Arrow keys
 * move, Enter opens, Escape closes (the menu's own keys).
 */
export function StackFan({ content, shown, leaving, onClose }: StackFanProps) {
  const { t } = useI18n();
  const open = (path: string) => {
    backend.dockStackOpen(path).catch((error: unknown) => console.error("Cannot open the item", error));
  };
  // Top to bottom on screen: the oldest file first, the newest by the icon.
  const rows = [...content.entries].reverse();
  const lean = (position: number) => ({ "--fan-i": position, "--fan-x": `${leanOf(position)}px` }) as CSSProperties;

  return (
    <MenuShell
      label={content.name}
      shown={shown}
      leaving={leaving}
      onClose={onClose}
      className="menu--stack"
      style={{ "--fan-n": rows.length } as CSSProperties}
    >
      <button
        type="button"
        className="stack-pill stack-pill--folder"
        role="menuitem"
        data-menu-item=""
        style={lean(rows.length)}
        onClick={() => open(content.path)}
      >
        <span className="stack-pill__icon stack-pill__icon--glyph" aria-hidden="true">
          <FolderOpen size={18} />
        </span>
        <span className="stack-pill__name">{t("dockStack.openFolder", { name: content.name })}</span>
      </button>
      {rows.length === 0 && <div className="stack-pill stack-pill--empty">{t("dockStack.empty")}</div>}
      {rows.map((entry, row) => (
        <button
          key={entry.path}
          type="button"
          className="stack-pill"
          role="menuitem"
          data-menu-item=""
          title={entry.name}
          style={lean(rows.length - 1 - row)}
          onClick={() => open(entry.path)}
        >
          <EntryIcon entry={entry} />
          <span className="stack-pill__name">{entry.name}</span>
        </button>
      ))}
    </MenuShell>
  );
}
