import type { DockApp, Gap, StackFolder } from "../../shared/types";

/** One icon of the dock's row: an app, or a group of apps shown as one icon. */
export interface RowItem {
  /** An app's id, or `group:<id>` for a group (what Rust's `apply_order` reads). */
  key: string;
  pinned: boolean;
  /** The group's id, null for a single app. */
  group: string | null;
  /** The app, or the group's apps in their order. */
  apps: DockApp[];
  /** The line or space after it: the app's own, or the group's last app's. */
  gap: Gap | null;
  /** What its apps' windows count (unread messages), all together. */
  badge: number;
  /** One of its apps asks for attention. */
  attention: boolean;
}

const GROUP_PREFIX = "group:";

export function groupKey(group: string): string {
  return `${GROUP_PREFIX}${group}`;
}

export function isGroupKey(key: string): boolean {
  return key.startsWith(GROUP_PREFIX);
}

/**
 * The dock's apps as the row shows them: the apps of a group come together as
 * one item, where its first app stands. Pinned apps come first (as Rust sends
 * them), then the other apps with open windows.
 */
export function buildRow(apps: DockApp[]): RowItem[] {
  const items: RowItem[] = [];
  const seenGroups = new Set<string>();
  for (const app of apps) {
    if (!app.group) {
      items.push({ key: app.id, pinned: app.pinned, group: null, apps: [app], gap: app.gap, badge: app.badge, attention: app.attention });
      continue;
    }
    if (seenGroups.has(app.group)) continue;
    seenGroups.add(app.group);
    const members = apps.filter((candidate) => candidate.group === app.group);
    items.push({
      key: groupKey(app.group),
      pinned: true,
      group: app.group,
      apps: members,
      gap: members[members.length - 1]?.gap ?? null,
      badge: members.reduce((sum, member) => sum + member.badge, 0),
      attention: members.some((member) => member.attention),
    });
  }
  return items;
}

/** A stack of the row, or a group of stacks shown as one icon. */
export interface StackRowItem {
  /** `stack:<folder>` or `stackgroup:<id>` (what Rust's `apply_stack_order` reads). */
  key: string;
  group: string | null;
  stacks: StackFolder[];
}

/** The dock's stacks as the row shows them: a group's folders as one item, where its first one stands. */
export function buildStackRow(stacks: StackFolder[]): StackRowItem[] {
  const items: StackRowItem[] = [];
  const seenGroups = new Set<string>();
  for (const stack of stacks) {
    if (!stack.group) {
      items.push({ key: `stack:${stack.path}`, group: null, stacks: [stack] });
      continue;
    }
    if (seenGroups.has(stack.group)) continue;
    seenGroups.add(stack.group);
    items.push({ key: `stackgroup:${stack.group}`, group: stack.group, stacks: stacks.filter((candidate) => candidate.group === stack.group) });
  }
  return items;
}

/** The stack row's keys once the item `key` is dropped at position `to`; null when nothing moves. */
export function moveStackItem(items: StackRowItem[], key: string, to: number): string[] | null {
  const from = items.findIndex((item) => item.key === key);
  const moved = items[from];
  if (!moved || from === to) return null;
  const next = items.filter((item) => item.key !== key);
  next.splice(Math.min(to, next.length), 0, moved);
  return next.map((item) => item.key);
}

/** The row after an icon is dropped, and how many of its first items are pinned. */
export interface RowMove {
  items: RowItem[];
  pinnedCount: number;
}

/**
 * The row once the item `key` is dropped at position `to`: the same rules as
 * Rust's `apply_order`, so the page can show the result before Rust answers.
 * A pinned item stays among the pinned ones; an app that was not pinned
 * becomes pinned when it is dropped among them; dropped among the others it
 * stays where it was. Null when nothing changes.
 */
export function moveRowItem(items: RowItem[], key: string, to: number): RowMove | null {
  const from = items.findIndex((item) => item.key === key);
  const moved = items[from];
  if (!moved) return null;
  const pinnedItems = items.filter((item) => item.pinned).length;
  let destination: number;
  let placed = moved;
  if (moved.pinned) {
    destination = Math.min(to, pinnedItems - 1);
    if (destination === from) return null;
  } else {
    if (to >= pinnedItems) return null;
    destination = to;
    placed = { ...moved, pinned: true, apps: moved.apps.map((app) => ({ ...app, pinned: true })) };
  }
  const next = items.filter((item) => item.key !== key);
  next.splice(destination, 0, placed);
  return { items: next, pinnedCount: next.filter((item) => item.pinned).length };
}
