import { Broom, Plus } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";

import { useI18n } from "../../i18n/i18n-context";
import type { LookProps } from "../../shared/appearance";
import type { GroupItem, WidgetKind, WidgetSize } from "../../shared/types";
import { useCarousel } from "../recents/use-carousel";
import { GroupView } from "./cards/group-view";
import { WidgetView } from "./cards/widget-view";
import { useChoices } from "./edit-panels";
import { GAP, PITCH, type Box } from "./layout/grid";
import { newWidget } from "./layout/groups";
import { cellsOf, KIND_ORDER, WIDGET_KINDS, type DesignInfo } from "./layout/widget-kinds";
import { withSamples } from "./sample-data";
import { Surface } from "./surface";
import type { WidgetData } from "./use-readings";

import "./gallery.css";

/** Where the cards pile up: they are wider than the Recents' ones. */
const SPREAD_PX = 296;
/** The card's inside, what a sample must fit in. */
const SAMPLE_WIDTH = 220;
const SAMPLE_HEIGHT = 120;
/** A small widget drawn at its full size would look larger than a large one. */
const MAX_SAMPLE_SCALE = 0.82;
/** Cards further than that are not seen (see carousel-motion.ts): nothing to draw in them. */
const DRAWN_PER_SIDE = 5;
const STEP_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** Enough to fill the largest sample of a group. */
const SAMPLE_ITEMS = 12;

/** Opened again, the gallery is where it was left. */
let lastShown = "";

/** What is added: a kind, drawn one way, at one size. */
export interface Choice {
  kind: WidgetKind;
  design: DesignInfo;
  size: WidgetSize;
}

interface GalleryProps {
  bottomInset: number;
  data: WidgetData;
  /** The wallpaper, behind the samples as it is behind the widgets. */
  wallpaper: string | null;
  ink: "light" | "dark";
  /** The widgets' own appearance: the gallery around them has the dock's. */
  widgetLook: LookProps | null;
  /** Icons for the sample groups: the apps at hand, completed with those installed. */
  sampleItems: readonly GroupItem[];
  /** It folds back into the tongue. */
  leaving: boolean;
  /** `from`: the sample, the new card flies out of it. */
  onAdd: (choice: Choice, from: Box) => void;
  onTidy: () => void;
}

/**
 * The widgets that can be added, in the Recents' carousel: the design in
 * front is the one to take, the others recede on both sides.
 */
export function Gallery(props: GalleryProps) {
  const { bottomInset, data, wallpaper, ink, widgetLook, sampleItems, leaving, onAdd, onTidy } = props;
  const { t } = useI18n();
  const choices = useChoices();
  const samples = useMemo(() => {
    const known = new Map([...sampleItems, ...choices].map((item) => [item.target, item]));
    return [...known.values()].slice(0, SAMPLE_ITEMS);
  }, [choices, sampleItems]);
  const sampleData: Partial<Record<WidgetKind, WidgetData>> = useMemo(() => withSamples(data, t), [data, t]);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // A PC without a battery has nothing to show for it.
  const noBattery = data.power !== null && data.power.battery === null;
  const kinds = useMemo(() => KIND_ORDER.filter((kind) => kind !== "battery" || !noBattery), [noBattery]);
  const entries = useMemo(
    () =>
      kinds.flatMap((kind) =>
        WIDGET_KINDS[kind].designs.map((design) => ({ id: `${kind}-${design.id}`, kind, design })),
      ),
    [kinds],
  );
  const [shownId, setShownId] = useState(lastShown || (entries[0]?.id ?? ""));
  const [sizes, setSizes] = useState<Record<string, WidgetSize>>({});
  const selected = Math.max(0, entries.findIndex(({ id }) => id === shownId));
  const current = entries[selected];

  const show = useCallback((id: string | undefined) => {
    if (!id) return;
    lastShown = id;
    setShownId(id);
  }, []);
  // From the latest place: key repeat can fire twice before a render.
  const step = useCallback(
    (by: number) =>
      setShownId((id) => {
        const from = Math.max(0, entries.findIndex((entry) => entry.id === id));
        lastShown = entries[Math.max(0, Math.min(entries.length - 1, from + by))]?.id ?? id;
        return lastShown;
      }),
    [entries],
  );
  const cardRef = useCarousel(stageRef, {
    ids: entries.map(({ id }) => id),
    selected,
    isActive: true,
    onStep: step,
    spread: SPREAD_PX,
  });

  useEffect(() => rootRef.current?.focus({ preventScroll: true }), []);

  if (!current) return null;
  const sizeOf = (id: string, design: DesignInfo) => sizes[id] ?? design.initialSize;
  const add = () => {
    const sample = stageRef.current?.querySelector(".gallery-card[aria-selected='true'] .gallery-card__sample");
    const { left, top, width, height } = (sample ?? document.body).getBoundingClientRect();
    const choice = { kind: current.kind, design: current.design, size: sizeOf(current.id, current.design) };
    onAdd(choice, { x: left, y: top, w: width, h: height });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = STEP_KEYS[event.key];
    if (direction !== undefined) {
      event.preventDefault();
      step(direction);
    } else if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault();
      add();
    }
  };

  return (
    <div
      ref={rootRef}
      className="desk-gallery"
      role="dialog"
      aria-label={t("desktop.gallery.title")}
      tabIndex={-1}
      data-leaving={leaving || undefined}
      inert={leaving}
      style={{ bottom: bottomInset }}
      onKeyDown={onKeyDown}
    >
      <Surface shape="rising" />
      <div className="desk-gallery__kinds" role="tablist">
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={kind === current.kind}
            className="desk-gallery__kind"
            onClick={() => show(entries.find((entry) => entry.kind === kind)?.id)}
          >
            {t(`desktop.tab.${kind}`)}
          </button>
        ))}
      </div>

      <div ref={stageRef} className="desk-gallery__stage" role="listbox" aria-label={t("desktop.gallery.title")}>
        {entries.map(({ id, kind, design }, index) => (
          <GalleryCard
            key={id}
            cardRef={cardRef(id)}
            choice={{ kind, design, size: sizeOf(id, design) }}
            selected={index === selected}
            drawn={Math.abs(index - selected) <= DRAWN_PER_SIDE}
            data={sampleData[kind] ?? data}
            wallpaper={wallpaper}
            ink={ink}
            look={widgetLook}
            sampleItems={samples}
            onClick={() => (index === selected ? add() : show(id))}
          />
        ))}
      </div>

      <div className="desk-gallery__caption">
        <button
          type="button"
          className="desk-gallery__tidy"
          title={t("desktop.gallery.tidy.description")}
          onClick={onTidy}
        >
          <Broom size={15} />
          {t("desktop.gallery.tidy")}
        </button>
        <div className="desk-gallery__name">
          <b>{t(current.design.labelKey)}</b>
          <span>{t(WIDGET_KINDS[current.kind].labelKey)}</span>
        </div>
        <div className="desk-gallery__sizes" role="radiogroup" aria-label={t("desktop.size.label")}>
          {current.design.sizes.map(({ size, labelKey }) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={size === sizeOf(current.id, current.design)}
              onClick={() => setSizes((all) => ({ ...all, [current.id]: size }))}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface GalleryCardProps {
  cardRef: Ref<HTMLDivElement>;
  choice: Choice;
  selected: boolean;
  drawn: boolean;
  data: WidgetData;
  wallpaper: string | null;
  ink: "light" | "dark";
  look: LookProps | null;
  sampleItems: readonly GroupItem[];
  onClick: () => void;
}

function GalleryCard(props: GalleryCardProps) {
  const { cardRef, choice, selected, drawn, data, wallpaper, ink, look, sampleItems, onClick } = props;
  const { t } = useI18n();
  const { kind, design, size } = choice;
  const widget = useMemo(() => newWidget(kind, size, { design: design.id }), [kind, design, size]);
  const [columns, rows] = cellsOf(widget);
  const width = columns * PITCH - GAP;
  const height = rows * PITCH - GAP;
  const scale = Math.min(SAMPLE_WIDTH / width, SAMPLE_HEIGHT / height, MAX_SAMPLE_SCALE);
  return (
    <div
      ref={cardRef}
      className="gallery-card"
      role="option"
      aria-selected={selected}
      aria-label={`${t(WIDGET_KINDS[kind].labelKey)}, ${t(design.labelKey)}`}
      data-bare={design.bare === "initial"}
      data-ink={ink}
      onClick={onClick}
    >
      <div className="gallery-card__face" style={wallpaper ? { backgroundImage: `url("${wallpaper}")` } : undefined}>
        {drawn && (
          <div
            {...look}
            className="gallery-card__sample"
            data-tile={rows === 1 || undefined}
            data-glass={design.glass}
            inert
            style={{ ...look?.style, width, height, transform: `translate(-50%, -50%) scale(${scale})` }}
          >
            {kind === "group" ? (
              <GroupView name={t("desktop.group.apps")} items={sampleItems} mode={size} design={design.id} />
            ) : (
              <WidgetView widget={widget} data={data} />
            )}
          </div>
        )}
        <div className="gallery-card__shade" data-carousel-shade />
      </div>
      <span className="gallery-card__add" aria-hidden="true">
        <Plus size={14} weight="bold" />
      </span>
    </div>
  );
}
