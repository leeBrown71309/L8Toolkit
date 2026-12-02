import { ArrowsOutLineHorizontal, Eraser, FolderOpen, type Icon, LineVertical, SquaresFour, X } from "@phosphor-icons/react";

import { useI18n } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import { backend } from "../../../shared/backend";
import type { ItemAction, PopoverContent } from "../../../shared/types";
import { MenuGlyph, MenuItem, MenuShell } from "./dock-menu";

type ItemMenuContent = Extract<PopoverContent, { kind: "itemMenu" }>;

const ENTRIES: Record<ItemAction, { icon: Icon; labelKey: MessageKey; danger?: boolean }> = {
  openFolder: { icon: FolderOpen, labelKey: "dockItem.openFolder" },
  removeStack: { icon: X, labelKey: "dockItem.removeStack", danger: true },
  ungroup: { icon: SquaresFour, labelKey: "dockItem.ungroup" },
  addSeparator: { icon: LineVertical, labelKey: "dockMenu.addSeparator" },
  addSpace: { icon: ArrowsOutLineHorizontal, labelKey: "dockMenu.addSpace" },
  removeGap: { icon: Eraser, labelKey: "dockMenu.removeGap" },
};

interface ItemMenuProps {
  content: ItemMenuContent;
  shown: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/** The right-click menu of a stack or a group. */
export function ItemMenu({ content, shown, onClose }: ItemMenuProps) {
  const { t } = useI18n();
  const run = (action: ItemAction) => {
    backend.dockItemAction(action).catch((error: unknown) => console.error("Cannot run the menu entry", error));
  };
  return (
    <MenuShell label={content.title} shown={shown} onClose={onClose}>
      <div className="menu-section__label menu-section__label--app">{content.title}</div>
      {content.entries.map((action) => {
        const { icon, labelKey, danger } = ENTRIES[action];
        return (
          <MenuItem
            key={action}
            icon={<MenuGlyph glyph={icon} />}
            label={t(labelKey)}
            tone={danger ? "danger" : undefined}
            onSelect={() => run(action)}
          />
        );
      })}
    </MenuShell>
  );
}
