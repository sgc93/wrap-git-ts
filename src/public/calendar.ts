import { WrapGitError } from "../error.ts";
import { isoDay } from "../stats/calendar.ts";
import type { PublicYear } from "../types.ts";

const DAY_MS = 86_400_000;
const CELL = /<td\b[^>]*\bdata-date="(\d{4}-\d\d-\d\d)"[^>]*>/g;
const TIP = /<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g;
const COUNT = /^\s*(No|[\d,]+) contributions?\b/i;

const changed = (what: string): WrapGitError =>
  new WrapGitError("PUBLIC_DATA_CHANGED", `GitHub's contributions page no longer reads as expected (${what}). Use a token, or update wrap-git.`);

/**
 * Read a year of daily counts out of the contributions page GitHub serves at
 * `github.com/users/<login>/contributions`. Throws rather than guess when the page has changed.
 */
export const parseCalendar = (html: string, year: number, now = Date.now()): PublicYear => {
  const tips = new Map<string, string>();
  for (const [, id, text] of html.matchAll(TIP)) tips.set(id!, text!);

  const counts = new Map<string, number>();
  for (const [tag, date] of html.matchAll(CELL)) {
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    const read = COUNT.exec((id && tips.get(id)) ?? "");
    if (!read) throw changed(`no count for ${date}`);
    counts.set(date!, read[1]!.toLowerCase() === "no" ? 0 : Number(read[1]!.replace(/,/g, "")));
  }

  // The page runs to 31 December even in a year still in progress.
  const start = Date.UTC(year, 0, 1);
  const end = Math.min(Date.UTC(year, 11, 31), now);
  const days = [];
  for (let time = start; time <= end; time += DAY_MS) {
    const date = isoDay(time);
    const count = counts.get(date);
    // GitHub's own "today" can trail UTC by a day.
    if (count === undefined && time + DAY_MS > end && days.length) break;
    if (count === undefined) throw changed(counts.size ? `${date} is missing` : "no days found");
    days.push({ date, count });
  }
  return { year, total: days.reduce((sum, day) => sum + day.count, 0), days };
};
