import { FolderSimple } from "@phosphor-icons/react";
import type { MouseEvent } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { StackFolder } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";

/** How many of a group's folders its icon shows. */
const TILE_ICONS = 4;

function centreOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.left + box.width / 2;
}

function TileIcon({ path }: { path: string }) {
  const icon = useShellIcon(path);
  return icon ? (
    <img className="dock-group__icon" src={icon} alt="" draggable={false} />
  ) : (
    <span className="dock-group__icon dock-group__icon--fallback" aria-hidden="true">
      <FolderSimple size={10} weight="fill" />
    </span>
  );
}

interface DockStackGroupProps {
  group: string;
  stacks: StackFolder[];
  /** The group holds fewer folders than it may: another can join it. */
  groupable: boolean;
  onOpen: (group: string, anchorX: number) => void;
  onContextMenu: (group: string, anchorX: number) => void;
}

/** Several stacks kept together as one icon: a tile of their folders. A click opens a small dock of them. */
export function DockStackGroup({ group, stacks, groupable, onOpen, onContextMenu }: DockStackGroupProps) {
  const { t } = useI18n();
  const names = stacks.map((stack) => stack.name).join(", ");
  return (
    <button
      type="button"
      className="dock-item dock-item--group dock-item--stack"
      data-dock-item=""
      data-reorder-key={`stackgroup:${group}`}
      data-reorder-zone="stacks"
      data-groupable={groupable}
      data-dock-label={names}
      aria-label={t("dockStackGroup.label", { names })}
      onClick={(event) => onOpen(group, centreOf(event.currentTarget))}
      onContextMenu={(event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        onContextMenu(group, centreOf(event.currentTarget));
      }}
    >
      <span className="dock-item__icon">
        <span className="dock-group__tile" aria-hidden="true">
          {stacks.slice(0, TILE_ICONS).map((stack) => (
            <TileIcon key={stack.path} path={stack.path} />
          ))}
        </span>
      </span>
    </button>
  );
}
