import { describe, expect, test } from "bun:test";

import { PAGE_SIZE, pageCount, SINGLE_PAGE_LIMIT, statusPage } from "./status-pages";

const items = (count: number) => Array.from({ length: count }, (_, index) => `item${index}`);

describe("status area pages", () => {
  test("up to the limit, every item stays on one page with no arrow", () => {
    const page = statusPage(items(SINGLE_PAGE_LIMIT), 0);
    expect(page.items).toHaveLength(SINGLE_PAGE_LIMIT);
    expect(page.hasPrevious || page.hasNext).toBe(false);
  });

  test("past the limit, the first page ends with an arrow to the rest", () => {
    const all = items(13);
    expect(pageCount(all.length)).toBe(2);
    const first = statusPage(all, 0);
    expect(first.items).toEqual(all.slice(0, PAGE_SIZE));
    expect(first).toMatchObject({ hasPrevious: false, hasNext: true });
    const second = statusPage(all, 1);
    expect(second.items).toEqual(all.slice(PAGE_SIZE));
    expect(second).toMatchObject({ hasPrevious: true, hasNext: false });
  });

  test("a page never holds more places than a single full page", () => {
    for (let count = 1; count <= 20; count += 1) {
      for (let index = 0; index < pageCount(count); index += 1) {
        const page = statusPage(items(count), index);
        const places = page.items.length + Number(page.hasPrevious) + Number(page.hasNext);
        expect(places).toBeLessThanOrEqual(SINGLE_PAGE_LIMIT);
      }
    }
  });

  test("a page past the last one shows the last one (items were removed)", () => {
    expect(statusPage(items(9), 5).items).toEqual(items(9).slice(PAGE_SIZE));
    expect(statusPage(items(5), 1).items).toEqual(items(5));
  });

  test("every item is on exactly one page, in order", () => {
    for (let count = 1; count <= 20; count += 1) {
      const all = items(count);
      const pages = Array.from({ length: pageCount(count) }, (_, index) => statusPage(all, index).items);
      expect(pages.flat()).toEqual(all);
    }
  });
});
