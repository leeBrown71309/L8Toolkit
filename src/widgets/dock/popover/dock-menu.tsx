import {
  ArrowsOutLineHorizontal,
  Eraser,
  FolderOpen,
  GearSix,
  Globe,
  type Icon,
  LineVertical,
  PushPin,
  PushPinSlash,
  SignOut,
  X,
} from "@phosphor-icons/react";
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";


import { useI18n } from "../../../i18n/i18n-context";
import type { MessageKey } from "../../../i18n/messages/en";
import { backend } from "../../../shared/backend";
import type { DockMenuAction, DockMenuEntry, JumpCategory, JumpCategoryKind, JumpItem, PopoverContent } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";

type MenuContent = Extract<PopoverContent, { kind: "menu" }>;

const CATEGORY_LABELS: Record<Exclude<JumpCategoryKind, "custom">, MessageKey> = {
  pinned: "dockMenu.category.pinned",
  recent: "dockMenu.category.recent",
  frequent: "dockMenu.category.frequent",
  tasks: "dockMenu.category.tasks",
};

const ACTION_ICONS: Partial<Record<DockMenuAction, Icon>> = {
  pin: PushPin,
  unpin: PushPinSlash,
  removeFromGroup: SignOut,
  addSeparator: LineVertical,
  addSpace: ArrowsOutLineHorizontal,
  removeGap: Eraser,
  reveal: FolderOpen,
  close: X,
  settings: GearSix,
};

const ACTION_LABELS: Record<Exclude<DockMenuAction, "close">, MessageKey> = {
  open: "dockMenu.open",
  newWindow: "dockMenu.newWindow",
  pin: "dockMenu.pin",
  unpin: "dockMenu.unpin",
  removeFromGroup: "dockMenu.removeFromGroup",
  addSeparator: "dockMenu.addSeparator",
  addSpace: "dockMenu.addSpace",
  removeGap: "dockMenu.removeGap",
  reveal: "dockMenu.reveal",
  settings: "dockMenu.settings",
};

/** URLs (browsers' recent pages) have no file icon: a globe stands in. */
function isWebAddress(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^file:/i.test(target);
}

function ItemIcon({ path, fallback: Fallback }: { path: string | null; fallback?: Icon }) {
  const icon = useShellIcon(path && !isWebAddress(path) ? path : null);
  if (icon) return <img className="menu-item__icon" src={icon} alt="" draggable={false} />;
  const Glyph = Fallback ?? Globe;
  return (
    <span className="menu-item__icon menu-item__icon--glyph" aria-hidden="true">
      <Glyph size={15} />
    </span>
  );
}

interface MenuItemProps {
  icon: ReactNode;
  label: string;
  tone?: "danger";
  /** Shown on the right, dimmed (the current desktop). */
  hint?: string;
  checked?: boolean;
  onSelect: () => void;
}

export function MenuItem({ icon, label, tone, hint, checked, onSelect }: MenuItemProps) {
  return (
    <button
      type="button"
      className="menu-item"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      data-menu-item=""
      data-tone={tone}
      data-checked={checked}
      title={label}
      onClick={onSelect}
    >
      {icon}
      <span className="menu-item__label">{label}</span>
      {hint && <span className="menu-item__hint">{hint}</span>}
    </button>
  );
}

/** A glyph in the icon column of a menu item. */
export function MenuGlyph({ glyph: Glyph }: { glyph?: Icon }) {
  return (
    <span className="menu-item__icon menu-item__icon--glyph" aria-hidden="true">
      {Glyph && <Glyph size={15} />}
    </span>
  );
}

interface MenuShellProps {
  label: string;
  shown: boolean;
  /** Extra class for the menu's own layout. */
  className?: string;
  /** The menu is closing: it plays its exit before the window hides. */
  leaving?: boolean;
  style?: CSSProperties;
  /** Entries laid out in a grid: all four arrows move between them. */
  grid?: boolean;
  onClose: (restoreFocus: boolean) => void;
  children: ReactNode;
}

/** A menu's frame: the first entry takes the keyboard once on screen; arrows move, Escape closes. */
export function MenuShell({ label, shown, className, leaving, style, grid, onClose, children }: MenuShellProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shown) return;
    // The entry already chosen (the current desktop) first, else the first one.
    const menu = menuRef.current;
    const first =
      menu?.querySelector<HTMLElement>('[data-menu-item][data-checked="true"]') ??
      menu?.querySelector<HTMLElement>("[data-menu-item]");
    first?.focus({ preventScroll: true });
  }, [shown]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    const forward = event.key === "ArrowDown" || (grid && event.key === "ArrowRight");
    const backward = event.key === "ArrowUp" || (grid && event.key === "ArrowLeft");
    if (!forward && !backward) return;
    event.preventDefault();
    event.stopPropagation();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? [])];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const step = forward ? 1 : -1;
    items[(current + step + items.length) % items.length]?.focus();
  };

  return (
    <div
      ref={menuRef}
      className={className ? `menu ${className}` : "menu"}
      data-shown={shown}
      data-leaving={leaving}
      style={style}
      role="menu"
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}

function JumpCategoryView({ category, index }: { category: JumpCategory; index: number }) {
  const { t } = useI18n();
  const label = category.kind === "custom" ? category.name : t(CATEGORY_LABELS[category.kind]);
  const pick = (item: number) => {
    backend.dockPopoverJump(index, item).catch((error: unknown) => console.error("Cannot open the item", error));
  };
  return (
    <section className="menu-section" aria-label={label ?? undefined}>
      {label && <div className="menu-section__label">{label}</div>}
      {category.items.map((item: JumpItem, position) =>
        item.separator ? (
          <div key={position} className="menu-divider" role="separator" />
        ) : (
          <MenuItem
            key={position}
            icon={<ItemIcon path={item.icon ?? item.target} />}
            label={item.title}
            onSelect={() => pick(position)}
          />
        ),
      )}
    </section>
  );
}

function entryLabel(entry: DockMenuEntry, t: ReturnType<typeof useI18n>["t"]): string {
  if (entry.action === "close") return entry.count > 1 ? t("dockMenu.closeAll", { count: String(entry.count) }) : t("dockMenu.close");
  return t(ACTION_LABELS[entry.action]);
}

interface DockMenuProps {
  content: MenuContent;
  shown: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * An app's right-click menu, like the taskbar's: its jump list (pinned and
 * recent items, its own categories, its tasks), then what the dock can do
 * with the app. Arrow keys move, Enter picks, Escape closes.
 */
export function DockMenu({ content, shown, onClose }: DockMenuProps) {
  const { t } = useI18n();
  const appIcon = useShellIcon(content.app?.executable ?? null);
  const categories = content.categories.filter((category) => category.items.length > 0);

  const run = (action: DockMenuAction) => {
    backend.dockPopoverAction(action).catch((error: unknown) => console.error("Cannot run the menu entry", error));
  };

  const iconFor = (entry: DockMenuEntry) => {
    if (entry.action === "open" || entry.action === "newWindow") {
      return appIcon ? (
        <img className="menu-item__icon" src={appIcon} alt="" draggable={false} />
      ) : (
        <span className="menu-item__icon menu-item__icon--glyph" aria-hidden="true" />
      );
    }
    return <MenuGlyph glyph={ACTION_ICONS[entry.action]} />;
  };

  return (
    <MenuShell
      label={content.app ? t("dockMenu.label", { name: content.app.name }) : t("dockMenu.dockLabel")}
      shown={shown}
      onClose={onClose}
    >
      {categories.map((category) => (
        <JumpCategoryView key={`${category.kind}-${category.name ?? ""}`} category={category} index={content.categories.indexOf(category)} />
      ))}
      {categories.length > 0 && <div className="menu-divider" role="separator" />}
      {content.app && <div className="menu-section__label menu-section__label--app">{content.app.name}</div>}
      {content.entries.map((entry) => (
        <MenuItem
          key={entry.action}
          icon={iconFor(entry)}
          label={entryLabel(entry, t)}
          tone={entry.action === "close" ? "danger" : undefined}
          onSelect={() => run(entry.action)}
        />
      ))}
    </MenuShell>
  );
}
