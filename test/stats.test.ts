import assert from "node:assert/strict";
import { test } from "node:test";
import { currentStreak, languageShares, longestBreak, longestStreak, rank, rhythm, toDays } from "../src/stats/index.ts";

const days = (counts: number[], start = "2025-01-01") => toDays(counts, start, "2030-01-01");

test("toDays assigns consecutive dates across a leap day", () => {
  assert.deepEqual(
    days([1, 2, 3], "2024-02-28").map((d) => d.date),
    ["2024-02-28", "2024-02-29", "2024-03-01"]
  );
});

test("toDays drops days that have not happened yet", () => {
  assert.equal(toDays([1, 1, 1, 0, 0], "2025-01-01", "2025-01-03").length, 3);
});

test("longestStreak reports length and bounds", () => {
  assert.deepEqual(longestStreak(days([1, 0, 2, 3, 1, 0, 1])), { length: 3, start: "2025-01-03", end: "2025-01-05" });
  assert.deepEqual(longestStreak(days([0, 0])), { length: 0, start: null, end: null });
});

test("longestBreak measures the quietest stretch", () => {
  assert.equal(longestBreak(days([1, 0, 0, 0, 1, 0])).length, 3);
});

test("currentStreak survives an empty last day but not two", () => {
  assert.deepEqual(currentStreak(days([0, 1, 1, 0])), { length: 2, start: "2025-01-02", end: "2025-01-03" });
  assert.equal(currentStreak(days([1, 1, 0, 0])).length, 0);
  assert.equal(currentStreak([]).length, 0);
});

test("rhythm totals weekdays, months and weekends", () => {
  // 2025-01-01 is a Wednesday.
  const r = rhythm(days([1, 0, 0, 4, 5]));
  assert.deepEqual(r.weekdays, [5, 0, 0, 1, 0, 0, 4]);
  assert.equal(r.months[0], 10);
  assert.equal(r.weekendShare, 0.9);
  assert.equal(r.activeDays, 3);
  assert.equal(r.consistency, 0.6);
  assert.deepEqual(r.busiestDay, { date: "2025-01-05", count: 5 });
});

test("rhythm handles an empty calendar", () => {
  const r = rhythm([]);
  assert.equal(r.consistency, 0);
  assert.equal(r.weekendShare, 0);
  assert.equal(r.busiestDay, null);
});

test("languageShares weighs by commits, not repository size", () => {
  const shares = languageShares([
    { weight: 90, languages: [{ name: "Go", color: "#0ff", size: 10 }] },
    {
      weight: 10,
      languages: [
        { name: "HTML", color: null, size: 900_000 },
        { name: "Go", color: "#0ff", size: 100_000 }
      ]
    }
  ]);
  assert.deepEqual(
    shares.map((l) => [l.name, l.share, l.repositories]),
    [
      ["Go", 91, 2],
      ["HTML", 9, 1]
    ]
  );
});

test("languageShares ignores repositories without languages", () => {
  assert.deepEqual(languageShares([{ weight: 5, languages: [] }]), []);
});

test("rank rewards pull requests more than issues", () => {
  const base = { commits: 0, pullRequests: 0, issues: 0, reviews: 0, stars: 0, followers: 0 };
  assert.equal(rank(base).level, "C");
  assert.ok(rank({ ...base, pullRequests: 50 }).percentile < rank({ ...base, issues: 50 }).percentile);
  assert.ok(rank({ ...base, commits: 500 }, 5).percentile > rank({ ...base, commits: 500 }).percentile);
});

test("an empty streak belongs to the caller", () => {
  const streak = longestStreak([]);
  streak.length = 9;
  assert.equal(longestStreak([]).length, 0);
});
