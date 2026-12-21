import { checkLogin, checkYear, noUser } from "../check.ts";
import { WrapGitError } from "../error.ts";
import type { CallOptions } from "../options.ts";
import { rhythm } from "../stats/calendar.ts";
import { publicLifetime } from "../stats/lifetime.ts";
import { createTransport, type TransportOptions, type Usage } from "../transport.ts";
import type { PublicLifetime, PublicProfile, PublicRecap, PublicYear, PublicYearTotals, Repository } from "../types.ts";
import { parseCalendar } from "./calendar.ts";
import { LANGUAGE_COLORS } from "./colors.ts";

export interface PublicWrapGitOptions extends Omit<TransportOptions, "token" | "endpoint"> {
  /**
   * Where to read a year's contributions page. GitHub's own page sends no CORS header, so a browser
   * needs this to point at a server of yours that returns the same HTML.
   */
  calendarUrl?: (login: string, year: number) => string;
  /** Do not print the one-line note about what a token adds. */
  quiet?: boolean;
}

export interface PublicRepositoriesOptions extends CallOptions {
  /** Stop after this many repositories. */
  limit?: number;
  sort?: "stars" | "pushed" | "created";
}

/** The part of `WrapGit` that GitHub answers without a token, with narrower results. */
export interface PublicWrapGit {
  readonly mode: "public";
  /** Identity and counts. */
  profile(login: string, options?: CallOptions): Promise<PublicProfile>;
  /** One calendar year: daily counts and their total. */
  year(login: string, year: number, options?: CallOptions): Promise<PublicYear>;
  /** Every year since the account was created, oldest first. */
  timeline(login: string, options?: CallOptions): Promise<PublicYear[]>;
  /** With several accounts, one that does not exist is left out of the result and passed to `onSkipped`. */
  totals(login: string, years: number[], options?: CallOptions): Promise<PublicYearTotals[]>;
  totals(logins: string[], years: number[], options?: CallOptions): Promise<Record<string, PublicYearTotals[]>>;
  recap(login: string, year?: number, options?: CallOptions): Promise<PublicRecap>;
  /** Every year joined into one record: totals, streaks across years, repositories and dated milestones. */
  lifetime(login: string, options?: CallOptions): Promise<PublicLifetime>;
  /** Public repositories the account owns. */
  repositories(login: string, options?: PublicRepositoriesOptions): Promise<Repository[]>;
  readonly usage: Readonly<Usage>;
}

interface RestUser {
  login: string;
  type: string;
  name: string | null;
  bio: string | null;
  avatar_url: string;
  html_url: string;
  company: string | null;
  blog: string | null;
  location: string | null;
  created_at: string;
  followers: number;
  following: number;
  public_repos: number;
}

interface RestRepository {
  name: string;
  full_name: string;
  owner: { login: string };
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  private: boolean;
  fork: boolean;
  language: string | null;
  topics?: string[];
  created_at: string;
  pushed_at: string | null;
}

const API = "https://api.github.com";
const JSON_TYPE = "application/vnd.github+json";
const PAGE = 100;
const FALLBACK_COLOR = "#8b8b8b";
const LIMITED =
  "Without a token GitHub allows 60 API requests an hour per address, and this address has used them. A token raises that to 5,000: createWrapGit({ token }).";
const NOTE =
  "wrap-git: public mode. It reads calendars, profiles and public repositories, at 60 API requests an hour per address. " +
  "A token adds commits, pull requests, reviews, languages and private counts: createWrapGit({ token }).";

let noted = false;

const toRepository = (r: RestRepository): Repository => ({
  name: r.name,
  fullName: r.full_name,
  owner: r.owner.login,
  description: r.description,
  url: r.html_url,
  stars: r.stargazers_count,
  forks: r.forks_count,
  openIssues: r.open_issues_count,
  isPrivate: r.private,
  isFork: r.fork,
  language: r.language ? { name: r.language, color: LANGUAGE_COLORS[r.language] ?? FALLBACK_COLOR } : null,
  topics: (r.topics ?? []).slice(0, 10),
  createdAt: r.created_at,
  pushedAt: r.pushed_at
});

const ORDER: Record<NonNullable<PublicRepositoriesOptions["sort"]>, (a: Repository, b: Repository) => number> = {
  stars: (a, b) => b.stars - a.stars,
  pushed: (a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt)
};

/** A client for public data that needs no token. For everything else GitHub knows, use `createWrapGit`. */
export const createPublicWrapGit = (options: PublicWrapGitOptions = {}): PublicWrapGit => {
  const { calendarUrl, quiet = false, ...transportOptions } = options;
  const transport = createTransport(transportOptions);
  const pageOf = calendarUrl ?? ((login, year) => `https://github.com/users/${login}/contributions?from=${year}-01-01&to=${year}-12-31`);

  const get = async <T>(login: string, url: string, accept: string, read: (body: string) => T, signal?: AbortSignal): Promise<T> => {
    if (!quiet && !noted) {
      noted = true;
      console.info(NOTE);
    }
    try {
      return await transport.get(url, { accept, limited: LIMITED, signal }, read);
    } catch (error) {
      if (error instanceof WrapGitError && error.code === "NOT_FOUND") throw noUser(login);
      throw error;
    }
  };

  const rest = <T>(login: string, path: string, signal?: AbortSignal): Promise<T> =>
    get(login, `${API}${path}`, JSON_TYPE, (body) => {
      try {
        return JSON.parse(body) as T;
      } catch (cause) {
        throw new WrapGitError("GITHUB_API_ERROR", "GitHub answered with something that is not JSON.", { cause });
      }
    }, signal);

  const loadYear = async (login: string, year: number, signal?: AbortSignal): Promise<PublicYear> => {
    try {
      const page = await get(login, pageOf(login, year), "text/html", (html) => parseCalendar(html, year), signal);
      // The cache holds this object, so each caller gets a copy.
      return { ...page, days: page.days.map((day) => ({ ...day })) };
    } catch (error) {
      const blocked = error instanceof WrapGitError && error.code === "NETWORK_ERROR" && !calendarUrl && typeof document !== "undefined";
      if (!blocked) throw error;
      throw new WrapGitError(
        "NETWORK_ERROR",
        "A browser cannot read GitHub's contributions page. Pass `calendarUrl` to fetch it through a server of yours.",
        { cause: error }
      );
    }
  };

  async function totals(login: string, years: number[], options?: CallOptions): Promise<PublicYearTotals[]>;
  async function totals(logins: string[], years: number[], options?: CallOptions): Promise<Record<string, PublicYearTotals[]>>;
  async function totals(login: string | string[], years: number[], { signal, onSkipped }: CallOptions = {}) {
    const logins = [...new Set(Array.isArray(login) ? login : [login])].map(checkLogin);
    years.forEach(checkYear);
    const load = (l: string) => Promise.all(years.map(async (y) => ({ year: y, total: (await loadYear(l, y, signal)).total })));
    if (!Array.isArray(login)) return load(login);

    const rows = await Promise.all(
      logins.map((l) =>
        load(l).catch((error: unknown) => {
          if (error instanceof WrapGitError && error.code === "NOT_FOUND") return error;
          throw error;
        })
      )
    );
    const found: Record<string, PublicYearTotals[]> = {};
    logins.forEach((l, i) => {
      const own = rows[i]!;
      if (own instanceof WrapGitError) onSkipped?.(own, l);
      else found[l] = own;
    });
    return found;
  }

  const client: PublicWrapGit = {
    mode: "public",
    usage: transport.usage,
    totals,

    async profile(login, { signal } = {}) {
      const user = await rest<RestUser>(login, `/users/${checkLogin(login)}`, signal);
      if (user.type !== "User") throw noUser(login);
      const first = new Date(user.created_at).getUTCFullYear();
      return {
        login: user.login,
        name: user.name,
        bio: user.bio,
        avatarUrl: user.avatar_url,
        url: user.html_url,
        company: user.company,
        location: user.location,
        websiteUrl: user.blog || null,
        createdAt: user.created_at,
        followers: user.followers,
        following: user.following,
        repositories: user.public_repos,
        years: Array.from({ length: new Date().getUTCFullYear() - first + 1 }, (_, i) => first + i)
      };
    },

    async year(login, year, { signal } = {}) {
      return loadYear(checkLogin(login), checkYear(year), signal);
    },

    async timeline(login, options) {
      const { years } = await client.profile(login, options);
      return Promise.all(years.map((year) => loadYear(login, year, options?.signal)));
    },

    async recap(login, year = new Date().getUTCFullYear(), options) {
      checkYear(year);
      const [profile, current, [previous]] = await Promise.all([
        client.profile(login, options),
        client.year(login, year, options),
        client.totals(login, [year - 1], options)
      ]);
      return {
        profile,
        year: current,
        rhythm: rhythm(current.days),
        previous: previous!,
        growth: previous!.total ? Math.round(((current.total - previous!.total) / previous!.total) * 100) : null
      };
    },

    async lifetime(login, options) {
      const [profile, years, repositories] = await Promise.all([
        client.profile(login, options),
        client.timeline(login, options),
        client.repositories(login, options)
      ]);
      return publicLifetime({ profile, years, repositories });
    },

    async repositories(login, { limit = Infinity, sort = "stars", signal } = {}) {
      checkLogin(login);
      // The REST API cannot order by stars, so that order needs every page.
      const enough = sort === "stars" ? Infinity : limit;
      const order = sort === "stars" ? "pushed" : sort;
      const found: Repository[] = [];
      for (let page = 1; found.length < enough; page++) {
        const rows = await rest<RestRepository[]>(login, `/users/${login}/repos?type=owner&sort=${order}&direction=desc&per_page=${PAGE}&page=${page}`, signal);
        found.push(...rows.filter((r) => !r.private).map(toRepository));
        if (rows.length < PAGE) break;
      }
      return found.sort(ORDER[sort]).slice(0, limit);
    }
  };

  return client;
};
