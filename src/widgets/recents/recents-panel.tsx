import {
  ArrowSquareOut,
  Camera,
  Check,
  ClockCounterClockwise,
  DownloadSimple,
  File,
  LockSimple,
  PushPin,
  PushPinSlash,
  TextT,
  Tray,
  X,
} from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";

import { useI18n } from "../../i18n/i18n-context";
import { backend, describeError } from "../../shared/backend";
import type { RecentView } from "../../shared/types";
import { useShellIcon } from "../../shared/use-shell-icon";
import { isDragGesture, relativeAge } from "./recents-time";
import { useCarousel } from "./use-carousel";

import "./recents-panel.css";

const COPIED_FEEDBACK_MS = 1100;
/** One line of cards: up/down move like left/right. */
const STEP_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
const ERROR_DURATION_MS = 3200;
/** Fake password length: the real length is never hinted. */
const MASK = "••••••••••";

interface RecentsPanelProps {
  items: RecentView[];
  isActive: boolean;
  /** Files are being dragged over the notch. */
  dropActive: boolean;
  onClose: (restoreFocus: boolean) => void;
  onEngaged: () => void;
}

/**
 * The Recents tab: what was copied, captured or dropped on the notch lately.
 * A carousel: the selected card stands in front, the others recede on both
 * sides. Clicking a side card brings it to the front, clicking the front card
 * copies it again, dragging any card drops it into an app. Pinned items come
 * first, on the left.
 */
export function RecentsPanel({ items, isActive, dropActive, onClose, onEngaged }: RecentsPanelProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelected] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Removing the last card must not leave the selection past the end.
  const selected = Math.max(0, Math.min(selectedIndex, items.length - 1));
  const pinnedCount = items.filter((item) => item.pinned).length;
  /** A card being pinned or unpinned: the selection follows it to its new place. */
  const followRef = useRef<string | null>(null);

  useEffect(() => {
    if (isActive) rootRef.current?.focus({ preventScroll: true });
  }, [isActive]);

  // A new item arrives right after the pinned ones: the selection goes there.
  // Before the paint, so the carousel only ever heads for one place.
  const newestId = items.find((item) => !item.pinned)?.id;
  useLayoutEffect(() => {
    setSelected(pinnedCount);
    // Only the arrival matters here, not every pin change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestId]);

  // Declared after the effect above so it wins when a pin moves a card.
  useLayoutEffect(() => {
    const followed = followRef.current;
    if (!followed) return;
    const index = items.findIndex((item) => item.id === followed);
    if (index >= 0) {
      followRef.current = null;
      setSelected(index);
    }
  }, [items]);

  // From the latest value: key repeat can fire twice before a render.
  const last = items.length - 1;
  const step = useCallback(
    (by: number) => setSelected((index) => Math.max(0, Math.min(last, Math.min(index, last) + by))),
    [last],
  );

  const cardRef = useCarousel(stageRef, { ids: items.map((item) => item.id), selected, isActive, onStep: step });

  useEffect(() => {
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copiedId]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), ERROR_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [error]);

  const run = useCallback(
    (action: Promise<void>, onDone?: () => void) => {
      onEngaged();
      action.then(onDone).catch((failure: unknown) => setError(describeError(failure)));
    },
    [onEngaged],
  );

  const copy = useCallback((id: string) => run(backend.recentsCopy(id), () => setCopiedId(id)), [run]);
  const open = useCallback((id: string) => run(backend.recentsOpen(id)), [run]);
  const remove = useCallback((id: string) => run(backend.recentsRemove(id)), [run]);
  const startDrag = useCallback((id: string) => run(backend.recentsDrag(id)), [run]);
  const togglePin = useCallback(
    (item: RecentView) => {
      followRef.current = item.id;
      run(backend.recentsPin(item.id, !item.pinned));
    },
    [run],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onEngaged();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose(true);
      return;
    }
    const current = items[selected];
    // Alt+arrows and Alt+digits switch widgets.
    if (event.altKey || !current) return;
    const direction = STEP_KEYS[event.key];
    if (direction !== undefined) {
      event.preventDefault();
      step(direction);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setSelected(event.key === "Home" ? 0 : last);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (event.ctrlKey) {
        if (current.kind !== "text") open(current.id);
      } else {
        copy(current.id);
      }
    } else if (event.key === "Delete") {
      event.preventDefault();
      remove(current.id);
    } else if (event.ctrlKey && event.key.toLowerCase() === "p") {
      // Also keeps WebView2 from opening the print dialog.
      event.preventDefault();
      togglePin(current);
    }
  };

  return (
    <div ref={rootRef} className="recents" tabIndex={-1} onKeyDown={handleKeyDown} data-drop={dropActive}>
      {/* Kept bare on purpose: the keyboard shortcuts are listed in Settings › Recents. */}
      {items.length > 0 && (
        <div className="recents__bar">
          {/* Pinned items survive "Clear all": nothing to clear when only they are left. */}
          {items.length > pinnedCount && (
            <button
              type="button"
              className="recents__clear"
              title={pinnedCount > 0 ? t("recents.clear.keepsPinned") : undefined}
              onClick={() => run(backend.recentsClear())}
            >
              {t("recents.clear")}
            </button>
          )}
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState />
      ) : (
        <div
          ref={stageRef}
          className="recents__stage"
          role="listbox"
          aria-label={t("recents.list")}
          aria-activedescendant={items[selected] ? `recent-${items[selected].id}` : undefined}
        >
          {items.map((item, index) => (
            <RecentCard
              key={item.id}
              cardRef={cardRef(item.id)}
              item={item}
              selected={index === selected}
              copied={copiedId === item.id}
              onSelect={() => {
                onEngaged();
                setSelected(index);
              }}
              onCopy={() => copy(item.id)}
              onOpen={() => open(item.id)}
              onRemove={() => remove(item.id)}
              onTogglePin={() => togglePin(item)}
              onDragStart={() => startDrag(item.id)}
            />
          ))}
        </div>
      )}
      {error && (
        <div className="recents__error" role="alert">
          {error}
        </div>
      )}
      <div className="recents__drop" aria-hidden={!dropActive}>
        <DownloadSimple size={22} weight="bold" />
        <div>
          <div className="recents__drop-title">{t("recents.drop.title")}</div>
          <div className="recents__drop-text">{t("recents.drop.text")}</div>
        </div>
      </div>
    </div>
  );
}

interface RecentCardProps {
  cardRef: Ref<HTMLDivElement>;
  item: RecentView;
  selected: boolean;
  copied: boolean;
  onSelect: () => void;
  onCopy: () => void;
  onOpen: () => void;
  onRemove: () => void;
  onTogglePin: () => void;
  onDragStart: () => void;
}

function RecentCard({
  cardRef,
  item,
  selected,
  copied,
  onSelect,
  onCopy,
  onOpen,
  onRemove,
  onTogglePin,
  onDragStart,
}: RecentCardProps) {
  const { t } = useI18n();
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const age = relativeAge(item.createdAtMs);
  const missing = item.kind === "files" && item.files.every((file) => !file.exists);
  // Images, and files Windows has a thumbnail for, fill the whole card.
  const filePreview = item.kind === "files" && !missing && Boolean(item.thumbnail);
  const preview = item.kind === "image" || filePreview;

  // Pressing and moving a few pixels hands the item to a Windows drag, so it
  // can be dropped into any app; a press without movement is a click:
  // a side card comes to the front, the front card is copied.
  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest(".recent-card__action")) return;
    press.current = { x: event.clientX, y: event.clientY, dragged: false };
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (!start || start.dragged || missing || event.buttons !== 1) return;
    if (isDragGesture(start.x, start.y, event.clientX, event.clientY)) {
      start.dragged = true;
      onDragStart();
    }
  };
  const handlePointerUp = () => {
    const start = press.current;
    press.current = null;
    if (!start || start.dragged) return;
    if (selected) onCopy();
    else onSelect();
  };

  const label = cardLabel(item, t);
  return (
    <div
      ref={cardRef}
      id={`recent-${item.id}`}
      className="recent-card"
      role="option"
      aria-selected={selected}
      aria-label={label}
      title={t(selected ? "recents.cardHint" : "recents.sideCardHint")}
      data-kind={item.kind}
      data-preview={preview}
      data-pinned={item.pinned}
      data-missing={missing}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        press.current = null;
      }}
    >
      <div className="recent-card__face">
        <div className="recent-card__body">
          <CardContent item={item} />
        </div>
        <div className="recent-card__meta">
          {item.pinned && (
            <span className="recent-card__pin-mark" aria-label={t("recents.pinned")}>
              <PushPin size={11} weight="fill" />
            </span>
          )}
          <OriginIcon item={item} />
          <span className="recent-card__meta-text">
            {item.sensitive && item.sourceApp
              ? item.sourceApp
              : filePreview
                ? filesLabel(item)
                : t(age.key, { count: String(age.count) })}
          </span>
        </div>
        <div className="recent-card__shade" />
      </div>
      <div className="recent-card__actions">
        <button
          type="button"
          className="recent-card__action"
          aria-label={t(item.pinned ? "recents.unpin" : "recents.pin")}
          aria-pressed={item.pinned}
          title={`${t(item.pinned ? "recents.unpin" : "recents.pin")} (Ctrl+P)`}
          onClick={onTogglePin}
        >
          {item.pinned ? <PushPinSlash size={13} weight="bold" /> : <PushPin size={13} weight="bold" />}
        </button>
        {item.kind !== "text" && !missing && (
          <button type="button" className="recent-card__action" aria-label={t("recents.open")} title={`${t("recents.open")} (Ctrl+Enter)`} onClick={onOpen}>
            <ArrowSquareOut size={13} weight="bold" />
          </button>
        )}
        <button type="button" className="recent-card__action" aria-label={t("recents.remove")} title={`${t("recents.remove")} (${t("keys.delete")})`} onClick={onRemove}>
          <X size={13} weight="bold" />
        </button>
      </div>
      {/* The whole front card copies: the badge shows it, then unrolls "Copied". */}
      <div className="recent-card__copied" data-visible={copied} aria-hidden={!copied}>
        {t("recents.copied")}
      </div>
      {!missing && (
        <span className="recent-card__check" aria-hidden="true">
          <Check size={13} weight="bold" />
        </span>
      )}
    </div>
  );
}

function cardLabel(item: RecentView, t: ReturnType<typeof useI18n>["t"]): string {
  if (item.sensitive) return t("recents.hidden");
  if (item.kind === "text") return item.preview ?? "";
  if (item.kind === "image") return t(item.origin === "screenshot" ? "recents.origin.screenshot" : "recents.image");
  return item.files.map((file) => file.name).join(", ");
}

/** "Photo.jpg", or "Photo.jpg +2" for several files. */
function filesLabel(item: RecentView): string {
  const extra = item.files.length - 1;
  const name = item.files[0]?.name ?? "";
  return extra > 0 ? `${name} +${extra}` : name;
}

function CardContent({ item }: { item: RecentView }) {
  const { t } = useI18n();
  if (item.kind === "image") {
    return item.thumbnail ? (
      <img className="recent-card__image" src={item.thumbnail} alt="" draggable={false} />
    ) : (
      <Camera size={24} />
    );
  }
  if (item.kind === "files") {
    return item.thumbnail && item.files.some((file) => file.exists) ? (
      <img className="recent-card__image" src={item.thumbnail} alt="" draggable={false} />
    ) : (
      <FilesContent item={item} />
    );
  }
  if (item.sensitive) {
    return (
      <div className="recent-card__secret">
        <LockSimple size={16} weight="fill" />
        <span className="recent-card__mask">{MASK}</span>
        <span className="recent-card__secret-label">{t("recents.hidden")}</span>
      </div>
    );
  }
  return <p className="recent-card__text">{item.preview}</p>;
}

function FilesContent({ item }: { item: RecentView }) {
  const { t } = useI18n();
  const first = item.files[0];
  const icon = useShellIcon(first?.exists ? first.path : null);
  const extra = item.files.length - 1;
  const name = first?.exists === false ? t("recents.missing") : first?.name;
  return (
    <div className="recent-card__files">
      <span className="recent-card__file-icon">
        {icon ? <img src={icon} width={28} height={28} alt="" draggable={false} /> : <File size={24} />}
        {extra > 0 && <span className="recent-card__file-count">+{extra}</span>}
      </span>
      <span className="recent-card__file-name" title={first?.name}>
        {name}
      </span>
    </div>
  );
}

function OriginIcon({ item }: { item: RecentView }) {
  if (item.sensitive) return <LockSimple size={11} weight="bold" />;
  if (item.origin === "screenshot") return <Camera size={11} weight="bold" />;
  if (item.origin === "shelf") return <Tray size={11} weight="bold" />;
  if (item.kind === "text") return <TextT size={11} weight="bold" />;
  return <ClockCounterClockwise size={11} weight="bold" />;
}

function EmptyState() {
  const { t } = useI18n();
  return (
    <div className="recents-empty">
      <span className="recents-empty__icon">
        <ClockCounterClockwise size={20} />
      </span>
      <div>
        <div className="recents-empty__title">{t("recents.empty.title")}</div>
        <p className="recents-empty__text">{t("recents.empty.text")}</p>
      </div>
    </div>
  );
}
