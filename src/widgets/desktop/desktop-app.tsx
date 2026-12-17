import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";

import { useI18n } from "../../i18n/i18n-context";
import { useApplyAppearance, useLook, useSettingsSnapshot } from "../../shared/appearance";
import { backend, BACKEND_EVENTS, describeError } from "../../shared/backend";
import type { AnimationSpeed, DesktopStage, DesktopWidget, GroupItem, WidgetPart } from "../../shared/types";
import { useBackendEvent } from "../../shared/use-backend-event";
import { AppIcon } from "./cards/group-view";
import { DesktopCard } from "./desktop-card";
import { EditBar, GroupEditor } from "./edit-panels";
import { Gallery, type Choice } from "./gallery";
import { HoverLabel } from "./hover-label";
import { firstLayout, spotForNew } from "./layout/first-layout";
import { boxAt, GAP, isFree, measureGrid, nearestFree, PITCH, placeWidgets, type Box } from "./layout/grid";
import { moveItem, newWidget, openGroupBox, overlaps, tidyGroups, withoutItem } from "./layout/groups";
import { cellsOf, designOf, showsPart, sizeForDesign, type DesignInfo } from "./layout/widget-kinds";
import { CardStage } from "./motion/card-stage";
import { SurfaceWallpaper } from "./surface";
import { useCardGestures, type GestureActions, type GestureScene } from "./use-card-gestures";
import { useDesktopWidgets, useGlassWallpaper, useViewport } from "./use-desktop-state";
import { useWidgetData } from "./use-readings";
import { useWallpaperInk } from "./use-wallpaper-ink";
import { WidgetMenu, type MenuPlace } from "./widget-menu";

import "@fontsource-variable/big-shoulders";
import "@fontsource-variable/big-shoulders-stencil";
import "@fontsource-variable/bodoni-moda";
import "@fontsource-variable/doto";
import "@fontsource-variable/quicksand";
import "@fontsource-variable/unbounded";
import "./desktop-cards.css";
import "./desktop.css";

const SPEED_FACTORS: Record<AnimationSpeed, number> = { slow: 0.7, normal: 1, fast: 1.4 };
/** The veil's fade (desktop.css): the window goes down once it is over. */
const VEIL_MS = 240;
const NOTICE_MS = 3200;
/** The gallery's way back into the tongue (gallery.css). */
const GALLERY_LEAVE_MS = 240;
/** The grip and the remove button stick out of the cards. */
const HIT_MARGIN = 8;
const HOP: Keyframe[] = [{ transform: "none" }, { transform: "translateY(-9px)", offset: 0.4 }, { transform: "none" }];

const AWAY: DesktopStage = { shown: false, front: false, editing: false };

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fire and forget: the page has nothing to do about a failure but say it. */
function report(action: string, outcome: Promise<unknown>): void {
  outcome.catch((error: unknown) => console.error(`Cannot ${action}`, error));
}

/** The latest value, for handlers that outlive a render. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Stays true for the time of the exit. */
function useLingering(open: boolean, leaveMs: number): boolean {
  const [lingering, setLingering] = useState(open);
  useEffect(() => {
    if (open) {
      setLingering(true);
      return;
    }
    const timer = window.setTimeout(() => setLingering(false), leaveMs);
    return () => window.clearTimeout(timer);
  }, [open, leaveMs]);
  return open || lingering;
}

/** Rust takes the pointer over these places only, at the desktop's level. */
function useHitArea(boxes: readonly Box[], dismissable: boolean): void {
  const key = JSON.stringify([boxes, dismissable]);
  useEffect(() => {
    const rects = boxes.map(({ x, y, w, h }) => ({
      left: x - HIT_MARGIN,
      top: y - HIT_MARGIN,
      right: x + w + HIT_MARGIN,
      bottom: y + h + HIT_MARGIN,
    }));
    report("report where the widgets are", backend.desktopHitArea(rects, dismissable));
    // `key` stands for both.
  }, [key]);
}

/**
 * One screen's widgets. The window covers the whole screen and stays at the
 * desktop's level, or comes in front: Rust decides (see desktop/mod.rs) and
 * this page plays the entrance, the exit and everything in between.
 */
export function DesktopApp() {
  const { t, locale } = useI18n();
  const settings = useSettingsSnapshot();
  const desktop = settings?.settings.desktop;
  useApplyAppearance(desktop?.appearance, settings?.systemAccentColor ?? null);
  const viewport = useViewport();
  const { snapshot, widgets, change } = useDesktopWidgets();
  // What adds and edits the widgets comes out of the dock: it looks like it.
  const dockAppearance = settings?.settings.dock.appearance;
  const chromeLook = useLook(dockAppearance, settings?.systemAccentColor ?? null);
  const widgetLook = useLook(desktop?.appearance, settings?.systemAccentColor ?? null);
  const wallpaper = useGlassWallpaper(desktop?.appearance.material, viewport);
  const chromeWallpaper = useGlassWallpaper(dockAppearance?.material, viewport);
  const anyGlass = (widgets ?? []).some((widget) => designOf(widget).glass);
  const glass = useGlassWallpaper(anyGlass ? "acrylic" : undefined, viewport);

  const [cardStage] = useState(() => new CardStage(prefersReducedMotion));
  const [stage, setStage] = useState<DesktopStage>(AWAY);
  const stageRef = useRef(stage);
  const shownRef = useRef(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const [menuRect, setMenuRect] = useState<DOMRect | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [groupIsNew, setGroupIsNew] = useState(false);
  /** The edit mode was only entered for the group's editor: it ends with it. */
  const editorAlone = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const origins = useRef(new Map<string, Box>());
  const carriedRef = useRef<HTMLDivElement>(null);

  const grid = useMemo(() => measureGrid(viewport.width, viewport.height), [viewport.width, viewport.height]);
  const placed = useMemo(() => placeWidgets(grid, widgets ?? []), [grid, widgets]);
  const kinds = useMemo(() => new Set((widgets ?? []).map(({ kind }) => kind)), [widgets]);
  const lockedIds = useMemo(
    () => new Set((widgets ?? []).filter(({ locked }) => locked).map(({ id }) => id)),
    [widgets],
  );
  const lockedRef = useLatest(lockedIds);
  /** The locked ones stay on the desktop whatever the shortcut does, in both modes. */
  const stays = (id: string) => lockedRef.current.has(id);
  const onDesktop = stage.shown || lockedIds.size > 0;
  const anyShows = (part: WidgetPart) => (widgets ?? []).some((widget) => showsPart(widget, part));
  const data = useWidgetData({
    kinds,
    clocks: { weather: anyShows("weather"), gauges: anyShows("gauges") },
    translateTo: anyShows("translation") ? desktop?.lyrics.language || locale : null,
    gallery: galleryOpen,
    shown: onDesktop,
    weather: desktop?.weather,
  });
  const ink = useWallpaperInk(galleryOpen || anyGlass || (widgets ?? []).some(({ bare }) => bare), viewport);
  const galleryShown = useLingering(galleryOpen, GALLERY_LEAVE_MS);
  const bottomInset = snapshot?.bottomInset ?? 0;
  const pinned = settings?.settings.dock.pinned;
  const transition = useLatest(desktop?.transition ?? "notch");
  useEffect(() => cardStage.setSpeed(SPEED_FACTORS[desktop?.speed ?? "normal"]), [cardStage, desktop?.speed]);

  // A screen that never had widgets starts with a few.
  const untouched = snapshot !== null && widgets === null;
  useEffect(() => {
    if (!untouched || !pinned || !viewport.settled) return;
    const apps = snapshot.primary ? pinned : [];
    change(() => firstLayout(grid, apps, t("desktop.group.apps")));
  }, [untouched, pinned, viewport.settled, grid, change]);

  // Everything is laid out, still invisible: Rust can show the window.
  const ready = widgets !== null && settings !== null && viewport.settled;
  useEffect(() => {
    if (!ready) return;
    // A timer, not a frame: a hidden window draws none.
    const timer = window.setTimeout(() => report("show the widgets", backend.desktopReady()), 0);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const foldAll = useCallback(() => {
    setMenu(null);
    setOpenId(null);
    setGalleryOpen(false);
    setEditorId(null);
    editorAlone.current = false;
  }, []);

  useBackendEvent<DesktopStage>(BACKEND_EVENTS.desktopStage, (next) => {
    const previous = stageRef.current;
    stageRef.current = next;
    setStage(next);
    const settle = () => report("put the widgets' window away", backend.desktopSettled());
    if (next.shown === previous.shown) {
      // The locked ones appear if they were not there yet (the page just started away).
      if (!next.shown) cardStage.send(false, transition.current, settle, stays);
      // Back to the desktop without leaving the screen: only the veil goes.
      else if (previous.front && !next.front) window.setTimeout(settle, VEIL_MS);
      if (!next.editing) {
        setGalleryOpen(false);
        setEditorId(null);
      }
      return;
    }
    shownRef.current = next.shown;
    if (!next.shown) foldAll();
    const throughNotch = transition.current === "notch" && snapshot?.primary === true && !prefersReducedMotion();
    const swell = (swollen: boolean) => {
      if (throughNotch) report("swell the notch", backend.desktopSwellNotch(swollen));
    };
    swell(true);
    cardStage.send(
      next.shown,
      transition.current,
      () => {
        swell(false);
        if (!stageRef.current.shown) settle();
      },
      stays,
    );
  });

  // Locked or unlocked while the others are away: that one stays, or leaves too.
  const lockedKey = [...lockedIds].sort().join();
  useEffect(() => {
    const at = stageRef.current;
    if (!at.shown) cardStage.send(false, transition.current, () => {}, stays);
  }, [lockedKey]);
  useBackendEvent(BACKEND_EVENTS.desktopDismiss, () => {
    setMenu(null);
    setOpenId(null);
  });

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const find = (id: string | null) => (widgets ?? []).find((widget) => widget.id === id);
  const update = (id: string, patch: Partial<DesktopWidget>) =>
    change((all) => all.map((widget) => (widget.id === id ? { ...widget, ...patch } : widget)));
  const arrange = (editing: boolean) => report("arrange the widgets", backend.desktopSetEditing(editing));

  const editGroup = (id: string, isNew: boolean) => {
    // Typing a name needs the keyboard, which only the front gives.
    editorAlone.current = !stage.editing;
    setOpenId(null);
    setGalleryOpen(false);
    setGroupIsNew(isNew);
    setEditorId(id);
    if (!stage.editing) arrange(true);
  };
  const closeEditor = () => {
    setEditorId(null);
    if (editorAlone.current) arrange(false);
    editorAlone.current = false;
  };

  const remove = (id: string) => {
    if (openId === id) setOpenId(null);
    cardStage.dismiss(id, () => change((all) => all.filter((widget) => widget.id !== id)));
  };

  /** Keeps its place when the new shape fits there, else the nearest one that does. */
  const reshape = (widget: DesktopWidget, patch: Partial<DesktopWidget>) => {
    const home = placed.find(({ id }) => id === widget.id);
    if (!home) return;
    const cells = cellsOf({ ...widget, ...patch });
    const spot = isFree(grid, placed, home, cells, widget.id)
      ? home
      : nearestFree(grid, placed, boxAt(grid, home, cells), cells, widget.id);
    if (!spot) return setNotice(t("desktop.gallery.full"));
    update(widget.id, { ...patch, column: spot.column, row: spot.row });
  };
  const redesign = (widget: DesktopWidget, design: DesignInfo) => {
    if (design.id === designOf(widget).id) return;
    // A poster has no card; what had none keeps going without, where the design allows it.
    const bare = design.bare === "initial" || (design.bare === "allowed" && widget.bare);
    reshape(widget, { design: design.id, size: sizeForDesign(widget, design), bare });
  };

  const openItem = (groupId: string, item: GroupItem) => {
    const app = `[data-card="${groupId}"] [data-app="${CSS.escape(item.target)}"]`;
    const icon = document.querySelector(`${app} .desk-app__icon`);
    if (icon && !prefersReducedMotion()) icon.animate(HOP, { duration: 620, easing: "cubic-bezier(0.37, 0, 0.63, 1)" });
    if (openId === groupId) setOpenId(null);
    backend.desktopOpenItem(item.target).catch((error: unknown) => {
      console.error("Cannot open a group's item", error);
      setNotice(t("desktop.openFailed", { reason: describeError(error) }));
    });
  };

  const add = ({ kind, design, size }: Choice, from: Box) => {
    const name = kind === "group" ? t("desktop.group.default") : "";
    const draft = newWidget(kind, size, { name, design: design.id, bare: design.bare === "initial" });
    const spot = spotForNew(grid, widgets ?? [], draft);
    if (!spot) return setNotice(t("desktop.gallery.full"));
    origins.current.set(draft.id, from);
    setGalleryOpen(false);
    change((all) => [...all, { ...draft, ...spot }]);
    if (kind === "group") editGroup(draft.id, true);
  };

  const tidy = () =>
    backend
      .desktopItems()
      .then((items) => {
        const before = widgets ?? [];
        const names = {
          app: t("desktop.group.apps"),
          folder: t("desktop.group.folders"),
          file: t("desktop.group.files"),
        };
        const after = tidyGroups(grid, before, items, names);
        if (after.length === before.length) {
          const known = new Set(before.flatMap(({ items: held }) => held.map(({ target }) => target.toLowerCase())));
          const left = items.some(({ path }) => !known.has(path.toLowerCase()));
          return setNotice(t(left ? "desktop.gallery.full" : "desktop.tidy.nothing"));
        }
        setGalleryOpen(false);
        change(() => after);
      })
      .catch((error: unknown) => {
        console.error("Cannot read the Desktop", error);
        setNotice(describeError(error));
      });

  const scene = useLatest<GestureScene>({
    grid,
    widgets: widgets ?? [],
    placed,
    locked: desktop?.locked ?? false,
    editing: stage.editing,
    openId,
  });
  const actions = useLatest<GestureActions>({
    onMove: (id, { column, row }) => update(id, { column, row }),
    onResize: (id, size, { column, row }) => update(id, { size, column, row }),
    onClick: (id) => {
      const widget = find(id);
      if (widget?.kind !== "group") return;
      if (openId === id) return setOpenId(null);
      const [lone] = widget.items;
      if (widget.size !== "small") return;
      // A tile with one app is that app.
      if (lone && widget.items.length === 1) openItem(id, lone);
      else if (lone) setOpenId(id);
    },
    onOpenItem: openItem,
    onMoveItem: (from, item, to, spot) => {
      if (to) return change((all) => moveItem(all, from, to, item));
      if (!spot) return;
      const tile = newWidget("group", "small", { ...spot, name: item.name, items: [item] });
      change((all) => [...withoutItem(all, from, item.target), tile]);
    },
    onDragStart: () => {
      setMenu(null);
      setOpenId(null);
    },
  });
  const { view, drivenId, onPointerDown } = useCardGestures(cardStage, scene, actions, carriedRef);

  const openWidget = find(openId);
  const openHome = placed.find(({ id }) => id === openId);
  const openBox =
    openWidget && openHome
      ? openGroupBox(boxAt(grid, openHome, openHome.cells), openWidget.items.length, viewport, bottomInset)
      : null;
  const boxes = new Map(
    placed.map((home) => [home.id, home.id === openId && openBox ? openBox : boxAt(grid, home, home.cells)]),
  );
  const menuBox = menu && menuRect ? { x: menuRect.x, y: menuRect.y, w: menuRect.width, h: menuRect.height } : null;
  // Away, only what stayed takes the pointer.
  const hitBoxes = [...boxes].filter(([id]) => stage.shown || lockedIds.has(id)).map(([, box]) => box);
  useHitArea([...hitBoxes, ...(menuBox ? [menuBox] : [])], menu !== null || openId !== null);

  // A press beside what is open folds it.
  const folding = useLatest({ menu, openId, galleryOpen });
  useEffect(() => {
    const fold = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const { menu: openMenu, openId: group, galleryOpen: gallery } = folding.current;
      if (openMenu && !target?.closest(".desk-menu")) setMenu(null);
      if (group && !target?.closest(`[data-card="${group}"], .desk-menu`)) setOpenId(null);
      if (gallery && !target?.closest(".desk-gallery, .desk-editbar")) setGalleryOpen(false);
    };
    document.addEventListener("pointerdown", fold, true);
    return () => document.removeEventListener("pointerdown", fold, true);
  }, []);

  const escape = useLatest(() => {
    if (menu) return setMenu(null);
    if (editorId) return closeEditor();
    if (galleryOpen) return setGalleryOpen(false);
    if (openId) return setOpenId(null);
    if (stage.editing) return arrange(false);
    if (stage.front) report("send the widgets back", backend.desktopSendBack());
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") escape.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const pressVeil = () => {
    // With something open, that press only folds it (see above).
    if (menu || openId || galleryOpen) return;
    if (editorId) return closeEditor();
    if (!stage.editing) report("send the widgets back", backend.desktopSendBack());
  };

  const openMenu = (widget: DesktopWidget, event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const target = (event.target as Element).closest<HTMLElement>("[data-app]")?.dataset.app;
    setMenuRect(null);
    setMenu({
      widgetId: widget.id,
      item: widget.items.find((item) => item.target === target) ?? null,
      x: event.clientX,
      y: event.clientY,
    });
  };

  const menuWidget = menu ? find(menu.widgetId) : undefined;
  const editedGroup = find(editorId);
  /** Runs a menu entry, then closes the menu. */
  const pick = (action: () => void) => () => {
    setMenu(null);
    action();
  };
  const sampleItems = useMemo(() => {
    const held = (widgets ?? []).flatMap(({ items }) => items);
    const docked = (pinned ?? []).map(({ name, path }) => ({ name, target: path }));
    const known = new Map([...held, ...docked].map((item) => [item.target, item]));
    return [...known.values()];
  }, [widgets, pinned]);

  return (
    <div
      className="desk"
      data-front={stage.front}
      data-editing={stage.editing}
      data-locked={(desktop?.locked ?? false) && !stage.editing}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="desk-veil" data-on={stage.front} onPointerDown={pressVeil} />
      <div
        className="desk-dots"
        data-on={stage.editing || view.arranging}
        style={{
          left: grid.x - GAP / 2 - PITCH / 2,
          top: grid.y - GAP / 2 - PITCH / 2,
          width: (grid.columns + 1) * PITCH,
          height: (grid.rows + 1) * PITCH,
        }}
      />
      <div
        className="desk-ghost"
        data-on={view.ghost !== null}
        style={
          view.ghost
            ? {
                width: view.ghost.w,
                height: view.ghost.h,
                transform: `translate(${view.ghost.x}px, ${view.ghost.y}px)`,
              }
            : undefined
        }
      />
      {(widgets ?? []).map((widget) => {
        const box = boxes.get(widget.id);
        // No room on this screen: kept in the layout, not drawn.
        if (!box) return null;
        return (
          <DesktopCard
            key={widget.id}
            widget={widget}
            box={box}
            stage={cardStage}
            drivenId={drivenId}
            shown={shownRef}
            origin={origins.current.get(widget.id)}
            data={data}
            wallpaper={designOf(widget).glass ? glass : wallpaper}
            // In front, the veil darkens the wallpaper: white reads everywhere.
            ink={stage.front ? "light" : ink.inkAt(box)}
            open={widget.id === openId}
            behind={openBox !== null && widget.id !== openId && overlaps(openBox, box)}
            held={view.heldId === widget.id}
            resizing={view.resizingId === widget.id}
            targeted={view.targetId === widget.id}
            carriedTarget={view.carried?.groupId === widget.id ? view.carried.item.target : null}
            onPointerDown={onPointerDown}
            onContextMenu={openMenu}
            onRemove={remove}
            onLock={(id, locked) => update(id, { locked })}
            onShowAll={setOpenId}
          />
        );
      })}

      <div {...chromeLook} className="desk-chrome">
        <SurfaceWallpaper value={chromeWallpaper}>
          <EditBar
            bottomInset={bottomInset}
            shown={stage.editing && !editedGroup}
            adding={galleryOpen}
            covered={galleryShown}
            onAdd={() => setGalleryOpen((open) => !open)}
            onDone={() => arrange(false)}
          />
          {galleryShown && stage.editing && (
            <Gallery
              bottomInset={bottomInset}
              data={data}
              wallpaper={ink.image}
              ink={ink.inkAt({ x: 0, y: 0, w: viewport.width, h: viewport.height })}
              widgetLook={widgetLook}
              sampleItems={sampleItems}
              leaving={!galleryOpen}
              onAdd={add}
              onTidy={() => void tidy()}
            />
          )}
          {editedGroup && stage.editing && (
            <GroupEditor
              group={editedGroup}
              isNew={groupIsNew}
              onChange={(patch) => update(editedGroup.id, patch)}
              onClose={closeEditor}
            />
          )}
          {menu && menuWidget && (
            <WidgetMenu
              widget={menuWidget}
              place={menu}
              onPlaced={setMenuRect}
              onDesign={(design) => redesign(menuWidget, design)}
              onResize={(size) => pick(() => reshape(menuWidget, { size }))()}
              onChange={(patch) => pick(() => update(menuWidget.id, patch))()}
              onTry={(patch) => update(menuWidget.id, patch)}
              hasKeyboard={stage.front}
              onNeedKeyboard={() => arrange(true)}
              onEditGroup={pick(() => editGroup(menuWidget.id, false))}
              onRemoveItem={(item) => pick(() => change((all) => withoutItem(all, menuWidget.id, item.target)))()}
              onArrange={pick(() => {
                setOpenId(null);
                arrange(true);
              })}
              onSettings={pick(() => report("open the settings", backend.desktopOpenSettings()))}
              onRemove={pick(() => remove(menuWidget.id))}
            />
          )}
          <div ref={carriedRef} className="desk-carried" data-on={view.carried !== null}>
            {view.carried && <AppIcon item={view.carried.item} />}
          </div>
          <HoverLabel disabled={menu !== null || view.arranging} />
          <div className="desk-notice" role="status" data-on={notice !== null} style={{ bottom: bottomInset + 64 }}>
            {notice}
          </div>
        </SurfaceWallpaper>
      </div>
    </div>
  );
}
