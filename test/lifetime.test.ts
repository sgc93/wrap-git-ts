import assert from "node:assert/strict";
import { test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import { lifetime, publicLifetime } from "../src/stats/index.ts";
import type { Repository, Year } from "../src/types.ts";
import { fakeFetch, profileNode, yearNode } from "./helpers.ts";

const DAY = 86_400_000;

const year = (y: number, counts: Record<string, number>, extra: Partial<Year> = {}): Year => {
  const days = [];
  for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push({ date, count: counts[date] ?? 0 });
  }
  const total = days.reduce((sum, d) => sum + d.count, 0);
  return { year: y, total, restricted: 0, commits: total, pullRequests: 0, issues: 0, reviews: 0, days, repositories: [], repositoryCount: 0, languages: [], created: [], topPullRequest: null, ...extra };
};

const repo = (fullName: string, createdAt: string, stars = 0, isFork = false): Repository => ({
  name: fullName.split("/")[1]!,
  fullName,
  owner: fullName.split("/")[0]!,
  description: null,
  url: `https://github.com/${fullName}`,
  stars,
  forks: 0,
  openIssues: 0,
  isPrivate: false,
  isFork,
  language: null,
  topics: [],
  createdAt,
  pushedAt: null
});

const profile = { createdAt: "2020-03-01T00:00:00Z" };

test("lifetime lets streaks and breaks cross the new year", () => {
  const life = lifetime({
    profile,
    years: [year(2020, { "2020-12-30": 2, "2020-12-31": 1 }), year(2021, { "2021-01-01": 4, "2021-01-02": 1, "2021-03-01": 60 })],
    repositories: []
  });
  assert.deepEqual(life.rhythm.longestStreak, { length: 4, start: "2020-12-30", end: "2021-01-02" });
  assert.equal(life.rhythm.longestBreak.start, "2021-03-02");
  assert.equal(life.firstDay, "2020-12-30");
  assert.equal(life.days[0]!.date, "2020-12-30");
  assert.equal(life.total, 68);
  assert.deepEqual(life.busiestMonth, { year: 2021, month: 2, count: 60 });
  assert.deepEqual(life.quartiles, [1, 2, 4]);
});

test("lifetime gives a year with nothing on record its own row", () => {
  const life = lifetime({ profile, years: [year(2020, { "2020-05-01": 1 }), year(2022, { "2022-05-01": 1 })], repositories: [] });
  assert.deepEqual(life.years.map((y) => [y.year, y.total, y.cumulative, y.days]), [[2020, 1, 1, 366], [2021, 0, 1, 0], [2022, 1, 2, 365]]);
  assert.equal(life.rhythm.longestStreak.length, 1);
  assert.equal(life.days.length, 975);
});

test("lifetime dates each milestone", () => {
  const life = lifetime({
    profile,
    years: [year(2020, { "2020-04-01": 60, "2020-04-03": 50 })],
    repositories: [repo("ada/first", "2020-03-05T00:00:00Z"), repo("ada/liked", "2020-06-01T00:00:00Z", 12), repo("ada/fork", "2020-01-01T00:00:00Z", 99, true)]
  });
  assert.deepEqual(life.milestones, [
    { kind: "joined", date: "2020-03-01" },
    { kind: "firstRepository", date: "2020-03-05", repository: "ada/first" },
    { kind: "firstContribution", date: "2020-04-01", count: 60 },
    { kind: "busiestDay", date: "2020-04-01", count: 60 },
    { kind: "contributions", date: "2020-04-03", count: 100, after: 2 },
    { kind: "topRepository", date: "2020-06-01", repository: "ada/liked", stars: 12 }
  ]);
  assert.deepEqual([life.repositories.owned, life.repositories.forks, life.repositories.stars], [2, 1, 12]);
  assert.deepEqual(life.repositories.mostStarred.map((r) => r.fullName), ["ada/liked"]);
  assert.deepEqual(life.years.map((y) => y.created), [2]);
});

test("lifetime weighs languages by each year's commits", () => {
  const language = (name: string, share: number) => ({ name, color: "#000", share, repositories: 1 });
  const life = lifetime({
    profile,
    years: [
      year(2020, { "2020-05-01": 100 }, { languages: [language("Go", 100)] }),
      year(2021, { "2021-05-01": 300 }, { languages: [language("Go", 50), language("Rust", 50)] })
    ],
    repositories: []
  });
  assert.deepEqual(life.languages, [
    { name: "Go", color: "#000", share: 62.5, years: 2, firstYear: 2020 },
    { name: "Rust", color: "#000", share: 37.5, years: 1, firstYear: 2021 }
  ]);
});

test("lifetime sums commits per repository over the years", () => {
  const active = (commits: number) => ({ fullName: "ada/tool", url: "https://github.com/ada/tool", description: null, stars: 0, commits, language: null });
  const life = lifetime({
    profile,
    years: [year(2020, { "2020-05-01": 1 }, { repositories: [active(4)] }), year(2022, { "2022-05-01": 1 }, { repositories: [active(6)] })],
    repositories: []
  });
  assert.deepEqual(life.repositories.mostCommitted, [{ fullName: "ada/tool", url: "https://github.com/ada/tool", commits: 10, years: 2, firstYear: 2020, lastYear: 2022 }]);
});

test("lifetime of an account with nothing on record is empty, not an error", () => {
  const life = lifetime({ profile, years: [], repositories: [] });
  assert.equal(life.total, 0);
  assert.deepEqual(life.days, []);
  assert.equal(life.firstDay, null);
  assert.deepEqual(life.years.map((y) => y.year), [2020]);
  assert.deepEqual(life.milestones, [{ kind: "joined", date: "2020-03-01" }]);
});

test("client lifetime reads the profile once, each year and the repositories", async () => {
  const { fetch, calls } = fakeFetch((call) => {
    if (call.query.includes("contributionYears")) return { body: { data: { user: profileNode([2024, 2023]) } } };
    if (call.query.includes("year: contributionsCollection")) return { body: { data: { user: { year: yearNode() } } } };
    return { body: { data: { user: { repositories: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } } };
  });
  const life = await createWrapGit({ token: "t", fetch }).lifetime("a");
  assert.equal(life.total, 20);
  assert.deepEqual(life.years.map((y) => y.year), [2020, 2021, 2022, 2023, 2024]);
  assert.equal(calls.length, 4);
});

test("publicLifetime is the same record without the parts that need a token", () => {
  const source = {
    profile,
    years: [year(2020, { "2020-12-30": 2, "2020-12-31": 1 }), year(2021, { "2021-01-01": 4, "2021-03-01": 60 })],
    repositories: [repo("a/first", "2020-04-01T00:00:00Z", 3), repo("a/copy", "2021-01-01T00:00:00Z", 9, true)]
  };
  const full = lifetime(source);
  const open = publicLifetime({ ...source, years: source.years.map(({ year, total, days }) => ({ year, total, days })) });
  assert.deepEqual([open.total, open.days, open.rhythm, open.milestones, open.quartiles], [full.total, full.days, full.rhythm, full.milestones, full.quartiles]);
  assert.deepEqual(open.years.map((y) => y.cumulative), full.years.map((y) => y.cumulative));
  assert.deepEqual(open.repositories.mostStarred, full.repositories.mostStarred);
  assert.equal("commits" in open || "languages" in open || "commits" in open.years[0]!, false);
});
