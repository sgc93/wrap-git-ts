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
