import type { Rank } from "../types.ts";

export interface RankInput {
  commits: number;
  pullRequests: number;
  issues: number;
  reviews: number;
  stars: number;
  followers: number;
}

const LEVELS: [max: number, level: string, label: string][] = [
  [1, "S", "Core Maintainer"],
  [12.5, "A+", "Elite Architect"],
  [25, "A", "Senior Contributor"],
  [37.5, "A-", "Production Ready"],
  [50, "B+", "Active Committer"],
  [62.5, "B", "Solid Mid-Level"],
  [75, "B-", "Rising Talent"],
  [87.5, "C+", "Growth Phase"],
  [100, "C", "Open Source Explorer"]
];

const exponential = (x: number) => 1 - 2 ** -x;
const heavyTail = (x: number) => x / (1 + x);

/** Pass `years` when the counts cover more than one year. */
export const rank = (input: RankInput, years = 1): Rank => {
  const span = Math.max(1, years);
  const score =
    (2 * exponential(input.commits / (250 * span)) +
      3 * exponential(input.pullRequests / (50 * span)) +
      exponential(input.issues / (25 * span)) +
      exponential(input.reviews / (5 * span)) +
      4 * heavyTail(input.stars / 50) +
      heavyTail(input.followers / 10)) /
    12;
  const percentile = Math.round((1 - score) * 10_000) / 100;
  const [, level, label] = LEVELS.find(([max]) => percentile <= max) ?? LEVELS[LEVELS.length - 1]!;
  return { level, label, percentile };
};
