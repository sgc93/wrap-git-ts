import type { Day, Rhythm, Streak } from "../types.ts";

const DAY_MS = 86_400_000;
const noStreak = (): Streak => ({ length: 0, start: null, end: null });

export const isoDay = (time: number | Date): string => new Date(time).toISOString().slice(0, 10);

/** Pair counts with consecutive dates from `start`, dropping days after `until`. */
export const toDays = (counts: number[], start: string, until = isoDay(new Date())): Day[] => {
  const first = Date.parse(start);
  return counts
    .map((count, i) => ({ date: isoDay(first + i * DAY_MS), count }))
    .filter((day) => day.date <= until);
};

const longestRun = (days: Day[], matches: (day: Day) => boolean): Streak => {
  let best = noStreak();
  let from = -1;
  days.forEach((day, i) => {
    if (!matches(day)) {
      from = -1;
      return;
    }
    if (from < 0) from = i;
    const length = i - from + 1;
    if (length > best.length) best = { length, start: days[from]!.date, end: day.date };
  });
  return best;
};

/** The longest run of consecutive active days. `days` must be in date order. */
export const longestStreak = (days: Day[]): Streak => longestRun(days, (d) => d.count > 0);

/** The longest run of days without a contribution. */
export const longestBreak = (days: Day[]): Streak => longestRun(days, (d) => d.count === 0);

/** An empty last day does not end the streak, because that day may not be over. */
export const currentStreak = (days: Day[]): Streak => {
  let end = days.length - 1;
  if (end >= 0 && days[end]!.count === 0) end--;
  let start = end;
  while (start >= 0 && days[start]!.count > 0) start--;
  const length = end - start;
  return length > 0 ? { length, start: days[start + 1]!.date, end: days[end]!.date } : noStreak();
};

export const rhythm = (days: Day[]): Rhythm => {
  const weekdays = new Array<number>(7).fill(0);
  const months = new Array<number>(12).fill(0);
  let total = 0;
  let activeDays = 0;
  let busiestDay: Day | null = null;

  for (const day of days) {
    const date = new Date(day.date);
    weekdays[date.getUTCDay()]! += day.count;
    months[date.getUTCMonth()]! += day.count;
    total += day.count;
    if (day.count === 0) continue;
    activeDays++;
    if (!busiestDay || day.count > busiestDay.count) busiestDay = day;
  }

  return {
    activeDays,
    consistency: days.length ? activeDays / days.length : 0,
    longestStreak: longestStreak(days),
    currentStreak: currentStreak(days),
    longestBreak: longestBreak(days),
    busiestDay,
    weekdays,
    months,
    weekendShare: total ? (weekdays[0]! + weekdays[6]!) / total : 0
  };
};
