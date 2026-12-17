import type { DesktopTransition } from "../../../shared/types";
import type { Box } from "../layout/grid";
import { createSpring, jumpSpring, stepSpring, type Spring } from "./spring";
import { IN_PLACE, TRANSITIONS } from "./transitions";

/** Stiffness of a card's position and size: settling, under the pointer, being resized. */
const SETTLE = 17;
const HELD = 34;
const RESIZING = 30;
const REST_PX = 0.05;
const REST_PRESENCE = 0.0008;
/** A long frame (the window was hidden) must not throw the cards across the screen. */
const MAX_FRAME_SECONDS = 0.05;
/** A window being shown needs an instant for its first frame; past this, nobody sees it. */
const FIRST_FRAME_GRACE_MS = 400;

type Grip = "none" | "held" | "resizing";

interface Card {
  element: HTMLElement;
  /** The wallpaper behind a glass card, kept still while the card moves. */
  wall: HTMLElement | null;
  x: Spring;
  y: Spring;
  w: Spring;
  h: Spring;
  presence: Spring;
  /** Its turn to move, when the cards go one after the other. */
  startAt: number;
  transition: DesktopTransition;
  grip: Grip;
  onGone: (() => void) | null;
}

const boxOf = ({ x, y, w, h }: Card): Box => ({ x: x.value, y: y.value, w: w.value, h: h.value });

/**
 * Moves the cards, outside React: one animation loop writes each card's
 * transform and size, and stops when everything rests.
 */
export class CardStage {
  private readonly cards = new Map<string, Card>();
  private frame = 0;
  private lastTime = 0;
  private onSettled: (() => void) | null = null;
  private speed = 1;
  private unseenTimer = 0;
  private drewFrame = false;

  constructor(private readonly reducedMotion: () => boolean) {}

  setSpeed(speed: number): void {
    this.speed = speed;
  }

  attach(id: string, element: HTMLElement, box: Box, shown: boolean, from: Box = box): void {
    const card: Card = {
      element,
      wall: null,
      x: createSpring(from.x),
      y: createSpring(from.y),
      w: createSpring(from.w),
      h: createSpring(from.h),
      presence: createSpring(shown ? 1 : 0),
      startAt: 0,
      transition: "fade",
      grip: "none",
      onGone: null,
    };
    this.cards.set(id, card);
    this.moveTo(id, box);
    this.paint(card);
  }

  detach(id: string): void {
    this.cards.delete(id);
  }

  /** The wallpaper comes after the card, or goes with the material. */
  setWall(id: string, wall: HTMLElement | null): void {
    const card = this.cards.get(id);
    if (!card) return;
    card.wall = wall;
    this.paint(card);
  }

  /** Where the card goes, from wherever it is now. */
  moveTo(id: string, box: Box): void {
    const card = this.cards.get(id);
    if (!card) return;
    card.x.target = box.x;
    card.y.target = box.y;
    card.w.target = box.w;
    card.h.target = box.h;
    this.wake();
  }

  hold(id: string, grip: Grip): void {
    const card = this.cards.get(id);
    if (card) card.grip = grip;
  }

  boxNow(id: string): Box | null {
    const card = this.cards.get(id);
    return card ? boxOf(card) : null;
  }

  /** One card leaves for good. */
  dismiss(id: string, onGone: () => void): void {
    const card = this.cards.get(id);
    if (!card) return onGone();
    card.transition = "cascade";
    card.startAt = 0;
    card.presence.target = 0;
    card.onGone = onGone;
    this.wake();
  }

  /**
   * Every card comes in or goes away, but those that `stays` keeps where they
   * are; `onSettled` once the last one is there.
   */
  send(shown: boolean, transition: DesktopTransition, onSettled: () => void, stays = (_id: string) => false): void {
    const style = this.reducedMotion() ? "fade" : transition;
    const { order, stagger } = TRANSITIONS[style];
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const now = performance.now();
    const targetOf = (id: string) => (shown || stays(id) ? 1 : 0);
    // Only those that change take a turn: one that stays does not hold the others back.
    const movers = [...this.cards.entries()]
      .filter(([id, card]) => card.onGone === null && card.presence.target !== targetOf(id))
      .sort(([, left], [, right]) => order(boxOf(left), viewport) - order(boxOf(right), viewport));
    movers.forEach(([id, card], index) => {
      // Leaving, then called back: it returns by the way it was taking.
      if (card.presence.value === 0 || card.presence.value === 1) card.transition = style;
      card.presence.target = targetOf(id);
      card.startAt = now + (index * stagger) / this.speed;
      this.paint(card);
    });
    this.onSettled = onSettled;
    // Nothing to move, nothing still moving: settled already, without waiting for a frame.
    const still = [...this.cards.values()].every(({ presence }) => presence.value === presence.target);
    if (movers.length === 0 && still) return this.finish();
    this.wake();
    // Hidden, or entirely under another window, the page draws no frame: the
    // end state at once, or the window and the notch would wait for it.
    this.drewFrame = false;
    window.clearTimeout(this.unseenTimer);
    this.unseenTimer = window.setTimeout(() => {
      if (!this.drewFrame) this.skipToEnd();
    }, FIRST_FRAME_GRACE_MS);
  }

  private skipToEnd(): void {
    for (const card of this.cards.values()) {
      jumpSpring(card.presence, card.presence.target);
      this.paint(card);
      this.leaveIfGone(card);
    }
    this.finish();
  }

  private wake(): void {
    if (this.frame !== 0) return;
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private finish(): void {
    const settled = this.onSettled;
    this.onSettled = null;
    settled?.();
  }

  private readonly tick = (now: number): void => {
    const seconds = Math.max(0, Math.min(MAX_FRAME_SECONDS, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.drewFrame = true;
    let moving = false;
    let travelling = false;
    for (const card of this.cards.values()) {
      const placing = this.place(card, seconds);
      const going = this.appear(card, seconds * this.speed, now);
      moving = placing || going || moving;
      travelling = going || travelling;
      this.paint(card);
    }
    this.frame = moving ? requestAnimationFrame(this.tick) : 0;
    if (!travelling) this.finish();
  };

  private place(card: Card, seconds: number): boolean {
    const stiffness = card.grip === "held" ? HELD : card.grip === "resizing" ? RESIZING : SETTLE;
    let moving = false;
    for (const spring of [card.x, card.y, card.w, card.h]) {
      moving = stepSpring(spring, stiffness, seconds, REST_PX) || moving;
    }
    return moving;
  }

  private appear(card: Card, seconds: number, now: number): boolean {
    const { presence, transition } = card;
    if (presence.value === presence.target && presence.velocity === 0) return false;
    if (now < card.startAt) return true;
    const { enter, leave } = TRANSITIONS[transition];
    const moving = stepSpring(presence, presence.target === 1 ? enter : leave, seconds, REST_PRESENCE);
    if (!moving) this.leaveIfGone(card);
    return moving;
  }

  private leaveIfGone(card: Card): void {
    if (card.presence.value !== 0) return;
    const gone = card.onGone;
    card.onGone = null;
    gone?.();
  }

  private paint(card: Card): void {
    const box = boxOf(card);
    const presence = card.presence.value;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const pose = presence === 1 ? IN_PLACE : TRANSITIONS[card.transition].pose(box, presence, viewport);
    const left = box.x + pose.dx;
    const top = box.y + pose.dy;
    const { style } = card.element;
    style.width = `${box.w}px`;
    style.height = `${box.h}px`;
    style.transform = `translate3d(${left}px, ${top}px, 0) scale(${pose.scale})`;
    style.opacity = String(pose.opacity);
    style.visibility = presence === 0 ? "hidden" : "visible";
    if (card.wall) card.wall.style.transform = `translate(${-left}px, ${-top}px)`;
  }
}
