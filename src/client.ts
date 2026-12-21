import { checkLogin, checkYear, noUser } from "./check.ts";
import { WrapGitError } from "./error.ts";
import { toProfile, toRepository, toTotals, toYear } from "./map.ts";
import {
  collection,
  PROFILE_FIELDS,
  RATE_LIMIT,
  REPOSITORY_FIELDS,
  TOTALS_FIELDS,
  yearFields,
  type ProfileNode,
  type RepositoryNode,
  type TotalsNode,
  type YearNode
} from "./queries.ts";
import type { CallOptions } from "./options.ts";
import { rhythm } from "./stats/calendar.ts";
import { lifetime } from "./stats/lifetime.ts";
import { rank } from "./stats/rank.ts";
import { createTransport, type TransportOptions, type Usage } from "./transport.ts";
import type { Lifetime, Profile, Recap, Repository, Viewer, Year, YearTotals } from "./types.ts";

export interface WrapGitOptions extends TransportOptions {
  /** Include private repositories the token can see. Off by default, so their names cannot leak into public pages. */
  includePrivate?: boolean;
}

export interface RepositoriesOptions extends CallOptions {
  /** Stop after this many repositories. */
  limit?: number;
  affiliation?: "owner" | "all";
  sort?: "stars" | "pushed" | "created";
}

export interface WrapGit {
  readonly mode: "token";
  /** Identity, counts and the years with activity. */
  profile(login: string, options?: CallOptions): Promise<Profile>;
  /** One calendar year: daily counts, totals, repositories and languages. */
  year(login: string, year: number, options?: CallOptions): Promise<Year>;
  /** Every year on record, oldest first, each with its 25 most active repositories. */
  timeline(login: string, options?: CallOptions): Promise<Year[]>;
  /**
   * Yearly totals for one or many accounts, batched into as few requests as possible.
   * With several, one that does not exist is left out of the result and passed to `onSkipped`.
   */
  totals(login: string, years: number[], options?: CallOptions): Promise<YearTotals[]>;
  totals(logins: string[], years: number[], options?: CallOptions): Promise<Record<string, YearTotals[]>>;
  /** Everything a year in review needs. */
  recap(login: string, year?: number, options?: CallOptions): Promise<Recap>;
  /** Every year joined into one record: totals, streaks across years, languages, repositories and dated milestones. */
  lifetime(login: string, options?: CallOptions): Promise<Lifetime>;
  repositories(login: string, options?: RepositoriesOptions): Promise<Repository[]>;
  pinned(login: string, options?: CallOptions): Promise<Repository[]>;
  /** The account the token belongs to. */
  viewer(options?: CallOptions): Promise<Viewer>;
  readonly usage: Readonly<Usage>;
}

interface Detail {
  repositories: number;
  languages: number;
}

// GitHub abandons a query after about ten seconds, so these are set by time rather than by rate-limit cost.
const FULL: Detail = { repositories: 100, languages: 10 };
const REDUCED: Detail = { repositories: 25, languages: 5 };
const LIGHT: Detail = { repositories: 8, languages: 3 };
const TOTALS_PER_QUERY = 10;

const SORT = { stars: "STARGAZERS", pushed: "PUSHED_AT", created: "CREATED_AT" } as const;

const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const isPresent = <T>(value: T | null): value is T => value !== null;

const isTooHeavy = (error: unknown): boolean =>
  error instanceof WrapGitError &&
  (error.code === "QUERY_TOO_LARGE" || error.code === "TIMEOUT" || [499, 502, 504].includes(error.httpStatus ?? 0));

export const createWrapGit = (options: WrapGitOptions = {}): WrapGit => {
  const { includePrivate = false, ...transportOptions } = options;
  const transport = createTransport(transportOptions);

  const fromUser = async <T>(login: string, fields: string, { signal, onSkipped }: CallOptions = {}): Promise<T> => {
    const data = await transport.query<{ user: T | null }>(
      `query($login: String!) { ${RATE_LIMIT} user(login: $login) { ${fields} } }`,
      { login: checkLogin(login) },
      { signal }
    );
    if (!data.user) throw noUser(login);
    data.withheld?.forEach(({ code, message }) => onSkipped?.(new WrapGitError(code, message), login));
    return data.user;
  };

  const loadYear = async (login: string, year: number, detail: Detail, options?: CallOptions): Promise<Year> => {
    try {
      const user = await fromUser<{ year: YearNode }>(
        login,
        collection("year", year, yearFields(detail.repositories, detail.languages)),
        options
      );
      return toYear(year, user.year, includePrivate);
    } catch (error) {
      if (!isTooHeavy(error) || detail === LIGHT) throw error;
      return loadYear(login, year, detail === FULL ? REDUCED : LIGHT, options);
    }
  };

  const loadTotals = async (pairs: [login: string, year: number][], signal?: AbortSignal): Promise<(YearTotals | null)[]> => {
    const fields = pairs
      .map(
        ([login, year], i) =>
          `u${i}: user(login: ${JSON.stringify(login)}) { ${collection("c", year, `${TOTALS_FIELDS} contributionCalendar { totalContributions }`)} }`
      )
      .join(" ");
    try {
      const data = await transport.query<Record<string, { c: TotalsNode } | null>>(`query { ${RATE_LIMIT} ${fields} }`, {}, { several: true, signal });
      return pairs.map(([, year], i) => {
        const user = data[`u${i}`];
        return user ? toTotals(year, user.c) : null;
      });
    } catch (error) {
      if (!isTooHeavy(error) || pairs.length === 1) throw error;
      const half = Math.ceil(pairs.length / 2);
      return (await Promise.all([loadTotals(pairs.slice(0, half), signal), loadTotals(pairs.slice(half), signal)])).flat();
    }
  };

  async function totals(login: string, years: number[], options?: CallOptions): Promise<YearTotals[]>;
  async function totals(logins: string[], years: number[], options?: CallOptions): Promise<Record<string, YearTotals[]>>;
  async function totals(login: string | string[], years: number[], { signal, onSkipped }: CallOptions = {}) {
    const logins = [...new Set(Array.isArray(login) ? login : [login])].map(checkLogin);
    years.forEach(checkYear);
    const pairs = logins.flatMap((l) => years.map((y): [string, number] => [l, y]));
    const rows = (await Promise.all(chunk(pairs, TOTALS_PER_QUERY).map((batch) => loadTotals(batch, signal)))).flat();
    const found: Record<string, YearTotals[]> = {};
    logins.forEach((l, i) => {
      const own = rows.slice(i * years.length, (i + 1) * years.length);
      if (own.every(isPresent)) found[l] = own;
      else if (!Array.isArray(login)) throw noUser(l);
      else onSkipped?.(noUser(l), l);
    });
    return Array.isArray(login) ? found : found[login];
  }

  const client: WrapGit = {
    mode: "token",
    usage: transport.usage,
    totals,

    async profile(login, options) {
      return toProfile(await fromUser<ProfileNode>(login, PROFILE_FIELDS, options));
    },

    async year(login, year, options) {
      return loadYear(login, checkYear(year), FULL, options);
    },

    async timeline(login, options) {
      const { years } = await client.profile(login, options);
      return Promise.all(years.map((year) => loadYear(login, year, REDUCED, options)));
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
        growth: previous!.total ? Math.round(((current.total - previous!.total) / previous!.total) * 100) : null,
        rank: rank({
          commits: current.commits,
          pullRequests: current.pullRequests,
          issues: current.issues,
          reviews: current.reviews,
          stars: profile.stars,
          followers: profile.followers
        })
      };
    },

    async lifetime(login, options) {
      const [profile, years, repositories] = await Promise.all([
        client.profile(login, options),
        client.timeline(login, options),
        client.repositories(login, options)
      ]);
      return lifetime({ profile, years, repositories });
    },

    async repositories(login, { limit = Infinity, affiliation = "owner", sort = "stars", ...options } = {}) {
      const affiliations = affiliation === "all" ? "[OWNER, ORGANIZATION_MEMBER, COLLABORATOR]" : "[OWNER]";
      const privacy = includePrivate ? "" : "privacy: PUBLIC,";
      const found: Repository[] = [];
      let after: string | null = null;
      do {
        const { repositories }: { repositories: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: (RepositoryNode | null)[] } } =
          await fromUser(
            login,
            `repositories(first: ${Math.min(100, limit - found.length)}, after: ${JSON.stringify(after)}, ${privacy}
              ownerAffiliations: ${affiliations}, affiliations: ${affiliations}, orderBy: { field: ${SORT[sort]}, direction: DESC }) {
              pageInfo { hasNextPage endCursor } nodes { ${REPOSITORY_FIELDS} }
            }`,
            options
          );
        found.push(...repositories.nodes.filter(isPresent).map(toRepository));
        after = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null;
      } while (after && found.length < limit);
      return found;
    },

    async pinned(login, options) {
      const { pinnedItems } = await fromUser<{ pinnedItems: { nodes: (RepositoryNode | null)[] } }>(
        login,
        `pinnedItems(first: 6, types: [REPOSITORY]) { nodes { ... on Repository { ${REPOSITORY_FIELDS} } } }`,
        options
      );
      return pinnedItems.nodes.filter(isPresent).map(toRepository).filter((r) => includePrivate || !r.isPrivate);
    },

    async viewer({ signal } = {}) {
      const { viewer } = await transport.query<{
        viewer: { login: string } & Record<
          "organizations" | "privateRepositories" | "repositoriesContributedTo" | "pullRequests" | "issues",
          { totalCount: number }
        >;
      }>(`query { ${RATE_LIMIT} viewer {
        login organizations { totalCount }
        privateRepositories: repositories(privacy: PRIVATE, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) { totalCount }
        repositoriesContributedTo(contributionTypes: [COMMIT, PULL_REQUEST, ISSUE, REPOSITORY]) { totalCount }
        pullRequests { totalCount } issues { totalCount }
      } }`, {}, { signal });
      return {
        login: viewer.login,
        organizations: viewer.organizations.totalCount,
        privateRepositories: viewer.privateRepositories.totalCount,
        contributedTo: viewer.repositoriesContributedTo.totalCount,
        pullRequests: viewer.pullRequests.totalCount,
        issues: viewer.issues.totalCount,
        sees: {
          privateRepositories: viewer.privateRepositories.totalCount > 0,
          organizations: viewer.organizations.totalCount > 0
        }
      };
    }
  };

  return client;
};
