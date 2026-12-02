import { FolderSimple } from "@phosphor-icons/react";
import type { MouseEvent } from "react";

import type { StackFolder } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";

interface DockStackProps {
  stack: StackFolder;
  /** Called with the icon's horizontal centre in the dock window (CSS px). */
  onOpen: (anchorX: number) => void;
  /** Right-click: the stack's menu (open the folder, remove it). */
  onContextMenu: (anchorX: number) => void;
}

/** A folder kept in the dock: its icon, and its latest files in a fan on click. */
export function DockStack({ stack, onOpen, onContextMenu }: DockStackProps) {
  const icon = useShellIcon(stack.path);
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onOpen(box.left + box.width / 2);
  };
  return (
    <button
      type="button"
      className="dock-item dock-item--stack"
      data-dock-item=""
      data-reorder-key={`stack:${stack.path}`}
      data-reorder-zone="stacks"
      data-groupable="true"
      aria-label={stack.name}
      data-dock-label={stack.name}
      onClick={handleClick}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        onContextMenu(box.left + box.width / 2);
      }}
    >
      <span className="dock-item__icon">
        {icon ? <img src={icon} alt="" draggable={false} /> : <FolderSimple size={24} weight="fill" />}
      </span>
    </button>
  );
}
