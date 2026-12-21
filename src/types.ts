export interface Language {
  name: string;
  color: string;
  /** Percentage, 0–100. */
  share: number;
  repositories: number;
}

export interface Day {
  /** `YYYY-MM-DD` */
  date: string;
  count: number;
}

export interface Profile {
  login: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string;
  url: string;
  company: string | null;
  location: string | null;
  websiteUrl: string | null;
  createdAt: string;
  followers: number;
  following: number;
  /** Public repositories the account owns. */
  repositories: number;
  organizations: number;
  contributedTo: number;
  pullRequests: number;
  mergedPullRequests: number;
  issues: number;
  /** Stars on the account's 100 most-starred public repositories. */
  stars: number;
  /** Years with activity on record, oldest first. */
  years: number[];
}

export interface Repository {
  name: string;
  fullName: string;
  owner: string;
  description: string | null;
  url: string;
  stars: number;
  forks: number;
  openIssues: number;
  isPrivate: boolean;
  isFork: boolean;
  language: { name: string; color: string } | null;
  topics: string[];
  createdAt: string;
  pushedAt: string | null;
}

export interface ActiveRepository {
  fullName: string;
  url: string;
  description: string | null;
  stars: number;
  commits: number;
  language: { name: string; color: string } | null;
}

export interface YearTotals {
  year: number;
  /** Everything on the contribution calendar, private work included. */
  total: number;
  /** Contributions GitHub counts but does not describe. */
  restricted: number;
  commits: number;
  pullRequests: number;
  issues: number;
  reviews: number;
}

export interface Year extends YearTotals {
  days: Day[];
  /** Repositories committed to, most commits first. Private ones are left out unless `includePrivate` is set. */
  repositories: ActiveRepository[];
  /** Number of repositories committed to, including any the list leaves out. */
  repositoryCount: number;
  /** Weighted by commits: where the year's work went, not how large the repositories are. */
  languages: Language[];
  created: { fullName: string; url: string; stars: number; createdAt: string }[];
  topPullRequest: {
    title: string;
    url: string;
    repository: string;
    merged: boolean;
    comments: number;
    reactions: number;
  } | null;
}

export interface Streak {
  length: number;
  start: string | null;
  end: string | null;
}

export interface Rhythm {
  activeDays: number;
  /** Share of elapsed days with at least one contribution, 0–1. */
  consistency: number;
  longestStreak: Streak;
  /** Streak still running on the last day, or the day before it. */
  currentStreak: Streak;
  longestBreak: Streak;
  busiestDay: Day | null;
  /** Sunday first. */
  weekdays: number[];
  months: number[];
  /** Share of contributions made on Saturday and Sunday, 0–1. */
  weekendShare: number;
}

export interface Recap {
  profile: Profile;
  year: Year;
  rhythm: Rhythm;
  previous: YearTotals;
  /** Percentage change in total contributions, or `null` when the year before was empty. */
  growth: number | null;
  rank: Rank;
}

export interface Rank {
  level: string;
  label: string;
  /** 0–100, lower is better. A heuristic, not a measured position among GitHub users. */
  percentile: number;
}

export interface Viewer {
  login: string;
  organizations: number;
  privateRepositories: number;
  contributedTo: number;
  pullRequests: number;
  issues: number;
  /** A count of zero can mean "none" or "not visible to this token". */
  sees: { privateRepositories: boolean; organizations: boolean };
}

export interface LifetimeYear extends YearTotals {
  /** Days of this year on record: fewer than a full year while it is in progress. */
  days: number;
  activeDays: number;
  /** Running total at the end of the year. */
  cumulative: number;
  /** Public repositories created, forks left out. */
  created: number;
  /** Sunday first. */
  weekdays: number[];
  languages: Language[];
}

export interface LifetimeLanguage {
  name: string;
  color: string;
  /** Percentage, 0–100, with each year counting for as much as its commits. */
  share: number;
  /** Years in which it took at least 1% of the commits. */
  years: number;
  firstYear: number;
}

export type Milestone =
  | { kind: "joined"; date: string }
  | { kind: "firstContribution"; date: string; count: number }
  /** The day the running total reached `count`, `after` days from the first active one. */
  | { kind: "contributions"; date: string; count: number; after: number }
  | { kind: "firstRepository"; date: string; repository: string }
  | { kind: "topRepository"; date: string; repository: string; stars: number }
  | { kind: "longestStreak"; date: string; length: number; end: string }
  | { kind: "busiestDay"; date: string; count: number };

export interface Lifetime {
  /** `YYYY-MM-DD` */
  joined: string;
  firstDay: string | null;
  lastDay: string | null;
  total: number;
  restricted: number;
  commits: number;
  pullRequests: number;
  issues: number;
  reviews: number;
  /** Every day from the first active one to the last on record, gaps filled with zero. */
  days: Day[];
  /** Read from `days`, so a streak or a break can cross a new year. */
  rhythm: Rhythm;
  /** `month` is 0–11. */
  busiestMonth: { year: number; month: number; count: number } | null;
  /** Counts at the quartiles of the active days: one scale for shading any year. */
  quartiles: [number, number, number];
  /** One entry per calendar year since the account was created, oldest first. */
  years: LifetimeYear[];
  languages: LifetimeLanguage[];
  repositories: {
    /** Forks are counted apart and left out of everything else here. */
    owned: number;
    forks: number;
    stars: number;
    mostStarred: Repository[];
    /** Summed over each year's most active repositories, so a long tail of small ones is missing. */
    mostCommitted: { fullName: string; url: string; commits: number; years: number; firstYear: number; lastYear: number }[];
  };
  /** In date order. */
  milestones: Milestone[];
}

/** What GitHub shows of an account without a token. */
export interface PublicProfile
  extends Pick<
    Profile,
    "login" | "name" | "bio" | "avatarUrl" | "url" | "company" | "location" | "websiteUrl" | "createdAt" | "followers" | "following" | "repositories"
  > {
  /** Every year since the account was created, oldest first. Unlike `Profile.years`, a year here can be empty. */
  years: number[];
}

/** A year as the public contribution calendar shows it: counts, with nothing about what they were. */
export type PublicYear = Pick<Year, "year" | "total" | "days">;

export type PublicYearTotals = Pick<YearTotals, "year" | "total">;

export interface PublicRecap {
  profile: PublicProfile;
  year: PublicYear;
  rhythm: Rhythm;
  previous: PublicYearTotals;
  /** Percentage change in total contributions, or `null` when the year before was empty. */
  growth: number | null;
}

export type PublicLifetimeYear = Omit<LifetimeYear, "restricted" | "commits" | "pullRequests" | "issues" | "reviews" | "languages">;

/** `Lifetime` without the parts that need a token: the split by kind, languages and the most committed repositories. */
export interface PublicLifetime
  extends Omit<Lifetime, "restricted" | "commits" | "pullRequests" | "issues" | "reviews" | "years" | "languages" | "repositories"> {
  years: PublicLifetimeYear[];
  repositories: Omit<Lifetime["repositories"], "mostCommitted">;
}
