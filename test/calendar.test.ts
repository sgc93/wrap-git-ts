import assert from "node:assert/strict";
import { test } from "node:test";
import type { WrapGitError } from "../src/error.ts";
import { parseCalendar } from "../src/public/calendar.ts";
import { calendarPage } from "./helpers.ts";

const LATER = Date.UTC(2030, 0, 1);
const counts: Record<string, number> = { "2024-01-01": 1, "2024-02-29": 1257, "2024-12-31": 4 };
const count = (date: string) => counts[date] ?? 0;
const changed = (error: WrapGitError) => error.code === "PUBLIC_DATA_CHANGED";

test("a contributions page is read into days in date order", () => {
  const year = parseCalendar(calendarPage(2024, count), 2024, LATER);
  assert.equal(year.days.length, 366);
  assert.deepEqual([year.days[0], year.days[59], year.days.at(-1)], [
    { date: "2024-01-01", count: 1 },
    { date: "2024-02-29", count: 1257 },
    { date: "2024-12-31", count: 4 }
  ]);
  assert.equal(year.total, 1262);
});

test("a year in progress stops at today, though the page runs to December", () => {
  const year = parseCalendar(calendarPage(2024, () => 2), 2024, Date.UTC(2024, 2, 10, 15));
  assert.equal(year.days.at(-1)!.date, "2024-03-10");
  assert.equal(year.total, 140);
});

test("a page whose last day has not started yet is still read", () => {
  const page = calendarPage(2024, () => 1, { cell: "2024-03-10" });
  assert.equal(parseCalendar(page, 2024, Date.UTC(2024, 2, 10, 1)).days.at(-1)!.date, "2024-03-09");
});

test("a page that no longer matches is refused, not guessed at", () => {
  assert.throws(() => parseCalendar("<html><body>Something else</body></html>", 2024, LATER), changed);
  assert.throws(() => parseCalendar(calendarPage(2024, count, { tip: "2024-05-05" }), 2024, LATER), changed);
  assert.throws(() => parseCalendar(calendarPage(2024, count, { cell: "2024-05-05" }), 2024, LATER), changed);
});
