/**
 * The pill's pages. With many items shown, the pill would stretch toward the
 * notch: past `SINGLE_PAGE_LIMIT` items it shows them `PAGE_SIZE` at a time,
 * with an arrow at its right end to the next page and one at its left end
 * back to the previous one. The arrows take the place of an item, so a full
 * page is never wider than a single page at its limit.
 */

/** Up to this many items, the pill holds them all. */
export const SINGLE_PAGE_LIMIT = 8;
/** Items on each page once the pill is paged (an arrow takes the last place). */
export const PAGE_SIZE = SINGLE_PAGE_LIMIT - 1;

export interface StatusPage<T> {
  items: T[];
  /** An arrow back to the previous page, before the items. */
  hasPrevious: boolean;
  /** An arrow to the next page, after the items. */
  hasNext: boolean;
}

/**
 * Where each page starts in the list. Every page has `SINGLE_PAGE_LIMIT`
 * places: its arrows take some, the items the rest (a middle page has two
 * arrows, the last one only the arrow back).
 */
function pageStarts(itemCount: number): number[] {
  if (itemCount <= SINGLE_PAGE_LIMIT) return [0];
  const starts = [0];
  let start = PAGE_SIZE;
  while (itemCount - start > PAGE_SIZE) {
    starts.push(start);
    start += PAGE_SIZE - 1;
  }
  starts.push(start);
  return starts;
}

/** How many pages these items need. */
export function pageCount(itemCount: number): number {
  return pageStarts(itemCount).length;
}

/** The page `index` of `items` (clamped to the pages there are). */
export function statusPage<T>(items: T[], index: number): StatusPage<T> {
  const starts = pageStarts(items.length);
  const page = Math.max(0, Math.min(index, starts.length - 1));
  return {
    items: items.slice(starts[page], starts[page + 1] ?? items.length),
    hasPrevious: page > 0,
    hasNext: page < starts.length - 1,
  };
}
