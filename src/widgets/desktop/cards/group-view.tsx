import { File } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

import { useI18n } from "../../../i18n/i18n-context";
import type { GroupItem } from "../../../shared/types";
import { useShellIcon } from "../../../shared/use-shell-icon";
import { groupDesign, groupLayout, type GroupMode, type IconPlace } from "../layout/groups";

interface GroupViewProps {
  name: string;
  items: readonly GroupItem[];
  mode: GroupMode;
  design?: string;
  /** The item under the pointer's drag, dimmed where it was. */
  carried?: string | null;
  /** The "+N" tile was clicked. */
  onShowAll?: () => void;
}

/** An item without room waits behind the "+N" tile at half its size. */
const WAITING_SCALE = 0.5;
const WAITING_INSET = 44 * ((1 - WAITING_SCALE) / 2);

function placeStyle(place: IconPlace | null, waiting: IconPlace): CSSProperties {
  if (place) return { transform: `translate(${place.x}px, ${place.y}px) scale(${place.scale})` };
  const inset = WAITING_INSET * waiting.scale;
  return {
    transform: `translate(${waiting.x + inset}px, ${waiting.y + inset}px) scale(${waiting.scale * WAITING_SCALE})`,
    opacity: 0,
    pointerEvents: "none",
  };
}

/**
 * A group's icons. The same elements serve every size and the unfolded group,
 * each mode only giving them another place, so they glide from one to the other.
 */
export function GroupView({ name, items, mode, design = "", carried = null, onShowAll }: GroupViewProps) {
  const { t } = useI18n();
  // Unfolded, every design is the same card.
  const drawn = mode === "open" ? "grid" : groupDesign(design);
  const { places, more, label } = groupLayout(mode, items.length, drawn);
  const lastPlace = [...places].reverse().find((place) => place !== null) ?? null;
  const waiting: IconPlace = more ?? lastPlace ?? { x: 0, y: 0, scale: 1 };
  const named = mode === "large" || mode === "open" || drawn === "list";
  return (
    <div className="desk-group" data-mode={mode} data-design={drawn}>
      <div className="desk-group__name">{name}</div>
      {items.length === 0 && mode !== "small" && <div className="desk-group__empty">{t("desktop.group.empty")}</div>}
      {items.map((item, index) => (
        <div
          key={item.target}
          className="desk-app"
          data-app={item.target}
          data-label={named || mode === "small" ? undefined : item.name}
          data-carried={carried === item.target || undefined}
          style={placeStyle(places[index] ?? null, waiting)}
        >
          <AppIcon item={item} />
          <span
            className="desk-app__name"
            // Scaled with its icon.
            style={label ? { width: label / (places[index]?.scale ?? 1) } : undefined}
          >
            {item.name}
          </span>
        </div>
      ))}
      <button
        type="button"
        className="desk-group__more"
        data-on={more !== null}
        tabIndex={more ? 0 : -1}
        aria-label={t("desktop.group.showAll")}
        style={{ transform: `translate(${waiting.x}px, ${waiting.y}px) scale(${waiting.scale})` }}
        onClick={onShowAll}
      >
        {more ? `+${more.count}` : ""}
      </button>
    </div>
  );
}

export function AppIcon({ item }: { item: GroupItem }) {
  const icon = useShellIcon(item.icon ?? item.target);
  return (
    <span className="desk-app__icon">
      {icon ? <img src={icon} alt="" draggable={false} /> : <File size={34} weight="fill" />}
    </span>
  );
}
