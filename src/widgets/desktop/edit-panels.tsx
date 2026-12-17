import { Check, MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { backend } from "../../shared/backend";
import type { DesktopWidget, GroupItem } from "../../shared/types";
import { AppIcon } from "./cards/group-view";
import { cellsOf } from "./layout/widget-kinds";
import { Surface } from "./surface";

interface EditBarProps {
  /** The dock's or the taskbar's height: the bar rises from it. */
  bottomInset: number;
  shown: boolean;
  /** The gallery is open: the first button closes it. */
  adding: boolean;
  /** The gallery is behind: it already draws the surface. */
  covered: boolean;
  onAdd: () => void;
  onDone: () => void;
}

/** A tongue above the dock while the widgets are being arranged. */
export function EditBar({ bottomInset, shown, adding, covered, onAdd, onDone }: EditBarProps) {
  const { t } = useI18n();
  return (
    <div className="desk-editbar" data-on={shown} style={{ bottom: bottomInset }} inert={!shown}>
      <Surface shape="rising" hidden={covered} />
      <button type="button" className="desk-editbar__button" aria-expanded={adding} onClick={onAdd}>
        <Plus size={14} weight="bold" className="desk-editbar__plus" />
        {t(adding ? "desktop.edit.close" : "desktop.edit.add")}
      </button>
      <button type="button" className="desk-editbar__button desk-editbar__button--primary" onClick={onDone}>
        {t("desktop.edit.done")}
      </button>
    </div>
  );
}

/** Enough to find anything, few enough to stay quick; a search narrows it. */
const MAX_CHOICES = 60;

/** What a group can hold: the installed apps, and what lies on the Desktop. */
export function useChoices(): GroupItem[] {
  const [choices, setChoices] = useState<GroupItem[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.all([backend.startAllApps(), backend.desktopItems()])
      .then(([apps, onDesktop]) => {
        if (!alive) return;
        const installed = apps.map(({ title, target, iconTarget }) => ({
          name: title,
          target,
          ...(iconTarget && iconTarget !== target ? { icon: iconTarget } : {}),
        }));
        const names = new Set(installed.map(({ name }) => name.toLowerCase()));
        // A desktop shortcut to an installed app is that app.
        const others = onDesktop
          .filter(({ name, kind }) => kind !== "app" || !names.has(name.toLowerCase()))
          .map(({ name, path }) => ({ name, target: path }));
        setChoices([...others, ...installed]);
      })
      .catch((error: unknown) => console.error("Cannot list the apps", error));
    return () => {
      alive = false;
    };
  }, []);
  return choices;
}

interface GroupEditorProps {
  group: DesktopWidget;
  /** Just added: its name is ready to be typed over. */
  isNew: boolean;
  onChange: (patch: Partial<DesktopWidget>) => void;
  onClose: () => void;
}

/** A group's name and content. */
export function GroupEditor({ group, isNew, onChange, onClose }: GroupEditorProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const choices = useChoices();
  // Those already in when the panel opened come first, and stay put when unticked.
  const [initial] = useState(group.items);
  const listed = useMemo(() => {
    const known = new Set(initial.map(({ target }) => target));
    const all = [...initial, ...choices.filter(({ target }) => !known.has(target))];
    const wanted = query.trim().toLowerCase();
    return (wanted ? all.filter(({ name }) => name.toLowerCase().includes(wanted)) : all).slice(0, MAX_CHOICES);
  }, [initial, choices, query]);
  const chosen = new Set(group.items.map(({ target }) => target));

  // Only a tile and a shelf have no room for their name.
  const nameHidden = cellsOf(group)[1] === 1;

  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true });
    if (isNew) nameRef.current?.select();
  }, [isNew]);

  const toggle = (item: GroupItem) =>
    onChange({
      items: chosen.has(item.target)
        ? group.items.filter(({ target }) => target !== item.target)
        : [...group.items, item],
    });

  return (
    <div className="desk-panel desk-editor" role="dialog" aria-label={t("desktop.menu.editGroup")}>
      <Surface shape="floating" />
      <label className="desk-editor__naming">
        <span>{t("desktop.picker.name")}</span>
        <input
          ref={nameRef}
          className="desk-editor__name"
          placeholder={t("desktop.group.default")}
          value={group.name}
          maxLength={60}
          spellCheck={false}
          onChange={(event) => onChange({ name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") onClose();
          }}
        />
        {nameHidden && <small>{t("desktop.picker.nameHidden")}</small>}
      </label>
      <label className="desk-editor__search">
        <MagnifyingGlass size={15} />
        <input
          value={query}
          placeholder={t("desktop.picker.search")}
          aria-label={t("desktop.picker.search")}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="desk-editor__list">
        {listed.map((item) => (
          <button
            key={item.target}
            type="button"
            role="checkbox"
            aria-checked={chosen.has(item.target)}
            className="desk-editor__choice"
            onClick={() => toggle(item)}
          >
            <AppIcon item={item} />
            <span className="desk-editor__label">{item.name}</span>
            <span className="desk-editor__tick">
              <Check size={12} weight="bold" />
            </span>
          </button>
        ))}
        {listed.length === 0 && query.trim() !== "" && <p className="desk-editor__none">{t("desktop.picker.none")}</p>}
      </div>
      <div className="desk-editor__actions">
        <button type="button" className="desk-editbar__button desk-editbar__button--primary" onClick={onClose}>
          {t("desktop.picker.done")}
        </button>
      </div>
    </div>
  );
}
