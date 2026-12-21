import type { Day, Lifetime, Milestone, Profile, PublicLifetime, PublicLifetimeYear, PublicYear, Repository, Year } from "../types.ts";
import { isoDay, rhythm } from "./calendar.ts";

const DAY_MS = 86_400_000;
const MARKS = [100, 1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];
const LISTED = 6;

export interface PublicLifetimeSource {
  profile: Pick<Profile, "createdAt">;
  /** Years with nothing on record may be left out. */
  years: PublicYear[];
  repositories: Repository[];
}

export interface LifetimeSource extends PublicLifetimeSource {
  /** As `timeline` returns them. */
  years: Year[];
}

const yearOf = (date: string): number => new Date(date).getUTCFullYear();

/** Join an account's years into one record, from daily counts and repositories alone. */
export const publicLifetime = ({ profile, years, repositories }: PublicLifetimeSource): PublicLifetime => {
  const byYear = new Map(years.map((y) => [y.year, y]));
  const firstYear = Math.min(yearOf(profile.createdAt), ...byYear.keys());
  const lastYear = Math.max(firstYear, ...byYear.keys());

  const counts = new Map<string, number>();
  for (const year of years) for (const day of year.days) counts.set(day.date, day.count);
  const dates = [...counts.keys()].sort();
  const firstDay = dates.find((date) => counts.get(date)! > 0) ?? null;
  const lastDay = firstDay ? dates.at(-1)! : null;

  const days: Day[] = [];
  if (firstDay && lastDay)
    for (let time = Date.parse(firstDay); time <= Date.parse(lastDay); time += DAY_MS) {
      const date = isoDay(time);
      days.push({ date, count: counts.get(date) ?? 0 });
    }
  const read = rhythm(days);

  const active = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const quartile = (q: number) => active[Math.floor(q * active.length)] ?? 0;

  const monthly = new Map<string, number>();
  for (const day of days) if (day.count) monthly.set(day.date.slice(0, 7), (monthly.get(day.date.slice(0, 7)) ?? 0) + day.count);
  const top = [...monthly].sort((a, b) => b[1] - a[1])[0];

  const owned = repositories.filter((r) => !r.isFork);
  const byStars = [...owned].sort((a, b) => b.stars - a.stars);

  let cumulative = 0;
  const rows: PublicLifetimeYear[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const data = byYear.get(year);
    const weekdays = new Array<number>(7).fill(0);
    for (const day of data?.days ?? []) weekdays[new Date(day.date).getUTCDay()]! += day.count;
    cumulative += data?.total ?? 0;
    rows.push({
      year,
      total: data?.total ?? 0,
      days: data?.days.length ?? 0,
      activeDays: data?.days.filter((d) => d.count > 0).length ?? 0,
      cumulative,
      created: owned.filter((r) => yearOf(r.createdAt) === year).length,
      weekdays
    });
  }

  const milestones: Milestone[] = [{ kind: "joined", date: profile.createdAt.slice(0, 10) }];
  if (firstDay) milestones.push({ kind: "firstContribution", date: firstDay, count: counts.get(firstDay)! });
  let running = 0;
  let next = 0;
  days.forEach((day, i) => {
    running += day.count;
    for (; next < MARKS.length && running >= MARKS[next]!; next++)
      milestones.push({ kind: "contributions", date: day.date, count: MARKS[next]!, after: i });
  });
  const oldest = [...owned].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (oldest) milestones.push({ kind: "firstRepository", date: oldest.createdAt.slice(0, 10), repository: oldest.fullName });
  const starred = byStars[0];
  if (starred && starred.stars > 0 && starred !== oldest)
    milestones.push({ kind: "topRepository", date: starred.createdAt.slice(0, 10), repository: starred.fullName, stars: starred.stars });
  const { longestStreak, busiestDay } = read;
  if (longestStreak.length > 1)
    milestones.push({ kind: "longestStreak", date: longestStreak.start!, length: longestStreak.length, end: longestStreak.end! });
  if (busiestDay) milestones.push({ kind: "busiestDay", date: busiestDay.date, count: busiestDay.count });

  return {
    joined: profile.createdAt.slice(0, 10),
    firstDay,
    lastDay,
    total: cumulative,
    days,
    rhythm: read,
    busiestMonth: top ? { year: Number(top[0].slice(0, 4)), month: Number(top[0].slice(5)) - 1, count: top[1] } : null,
    quartiles: [quartile(0.25), quartile(0.5), quartile(0.75)],
    years: rows,
    repositories: {
      owned: owned.length,
      forks: repositories.length - owned.length,
      stars: owned.reduce((stars, r) => stars + r.stars, 0),
      mostStarred: byStars.filter((r) => r.stars > 0).slice(0, LISTED)
    },
    milestones: milestones.sort((a, b) => a.date.localeCompare(b.date))
  };
};

/** Join an account's years into one record. */
export const lifetime = ({ profile, years, repositories }: LifetimeSource): Lifetime => {
  const record = publicLifetime({ profile, years, repositories });
  const byYear = new Map(years.map((y) => [y.year, y]));
  const sum = (pick: (year: Year) => number) => years.reduce((all, year) => all + pick(year), 0);

  const weights = new Map<string, { color: string; weight: number; years: number; firstYear: number }>();
  let weighed = 0;
  for (const year of years) {
    const weight = year.languages.length ? year.commits || year.total : 0;
    weighed += weight;
    for (const language of weight ? year.languages : []) {
      const entry = weights.get(language.name) ?? { color: language.color, weight: 0, years: 0, firstYear: year.year };
      entry.weight += (language.share / 100) * weight;
      if (language.share >= 1) entry.years++;
      entry.firstYear = Math.min(entry.firstYear, year.year);
      weights.set(language.name, entry);
    }
  }

  const committed = new Map<string, Lifetime["repositories"]["mostCommitted"][number]>();
  for (const year of years)
    for (const repo of year.repositories) {
      const entry = committed.get(repo.fullName) ?? { fullName: repo.fullName, url: repo.url, commits: 0, years: 0, firstYear: year.year, lastYear: year.year };
      entry.commits += repo.commits;
      entry.years++;
      entry.firstYear = Math.min(entry.firstYear, year.year);
      entry.lastYear = Math.max(entry.lastYear, year.year);
      committed.set(repo.fullName, entry);
    }

  return {
    ...record,
    restricted: sum((y) => y.restricted),
    commits: sum((y) => y.commits),
    pullRequests: sum((y) => y.pullRequests),
    issues: sum((y) => y.issues),
    reviews: sum((y) => y.reviews),
    years: record.years.map((row) => {
      const data = byYear.get(row.year);
      return {
        ...row,
        restricted: data?.restricted ?? 0,
        commits: data?.commits ?? 0,
        pullRequests: data?.pullRequests ?? 0,
        issues: data?.issues ?? 0,
        reviews: data?.reviews ?? 0,
        languages: data?.languages ?? []
      };
    }),
    languages: [...weights]
      .map(([name, v]) => ({ name, color: v.color, share: Math.round((v.weight / weighed) * 1000) / 10, years: v.years, firstYear: v.firstYear }))
      .sort((a, b) => b.share - a.share),
    repositories: { ...record.repositories, mostCommitted: [...committed.values()].sort((a, b) => b.commits - a.commits).slice(0, LISTED) }
  };
};
