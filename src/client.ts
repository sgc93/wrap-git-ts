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
import { rhythm } from "./stats/calendar.ts";
import { lifetime } from "./stats/lifetime.ts";
import { rank } from "./stats/rank.ts";
import { createTransport, type TransportOptions, type Usage } from "./transport.ts";
import type { Lifetime, Profile, Recap, Repository, Viewer, Year, YearTotals } from "./types.ts";

export interface WrapGitOptions extends TransportOptions {
  /** Include private repositories the token can see. Off by default, so their names cannot leak into public pages. */
  includePrivate?: boolean;
}

export interface RepositoriesOptions {
  /** Stop after this many repositories. */
  limit?: number;
  affiliation?: "owner" | "all";
  sort?: "stars" | "pushed" | "created";
}

export interface WrapGit {
  /** Identity, counts and the years with activity. */
  profile(login: string): Promise<Profile>;
  /** One calendar year: daily counts, totals, repositories and languages. */
  year(login: string, year: number): Promise<Year>;
  /** Every year on record, oldest first, each with its 25 most active repositories. */
  timeline(login: string): Promise<Year[]>;
  /** Yearly totals for one or many accounts, batched into as few requests as possible. */
  totals(login: string, years: number[]): Promise<YearTotals[]>;
  totals(logins: string[], years: number[]): Promise<Record<string, YearTotals[]>>;
  /** Everything a year in review needs. */
  recap(login: string, year?: number): Promise<Recap>;
  /** Every year joined into one record: totals, streaks across years, languages, repositories and dated milestones. */
  lifetime(login: string): Promise<Lifetime>;
  repositories(login: string, options?: RepositoriesOptions): Promise<Repository[]>;
  pinned(login: string): Promise<Repository[]>;
  /** The account the token belongs to. */
  viewer(): Promise<Viewer>;
  readonly usage: Readonly<Usage>;
}

interface Detail {
  repositories: number;
  languages: number;
}

const FIRST_YEAR = 2005;
const LOGIN = /^[a-z\d][a-z\d_-]{0,99}$/i;
// GitHub abandons a query after about ten seconds, so these are set by time rather than by rate-limit cost.
const FULL: Detail = { repositories: 100, languages: 10 };
const REDUCED: Detail = { repositories: 25, languages: 5 };
const LIGHT: Detail = { repositories: 8, languages: 3 };
const TOTALS_PER_QUERY = 10;

const SORT = { stars: "STARGAZERS", pushed: "PUSHED_AT", created: "CREATED_AT" } as const;

const checkLogin = (login: string): string => {
  if (typeof login !== "string" || !LOGIN.test(login))
    throw new WrapGitError("BAD_REQUEST", `"${login}" is not a valid GitHub username.`);
  return login;
};

const checkYear = (year: number): number => {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > new Date().getUTCFullYear())
    throw new WrapGitError("BAD_REQUEST", `${year} is not a year GitHub has data for.`);
  return year;
};

const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const isTooHeavy = (error: unknown): boolean =>
  error instanceof WrapGitError &&
  (error.code === "QUERY_TOO_LARGE" || error.code === "TIMEOUT" || [499, 502, 504].includes(error.httpStatus ?? 0));

export const createWrapGit = (options: WrapGitOptions = {}): WrapGit => {
  const { includePrivate = false, ...transportOptions } = options;
  const transport = createTransport(transportOptions);

  const fromUser = async <T>(login: string, fields: string): Promise<T> => {
    const data = await transport.query<{ user: T | null }>(
      `query($login: String!) { ${RATE_LIMIT} user(login: $login) { ${fields} } }`,
      { login: checkLogin(login) }
    );
    if (!data.user) throw new WrapGitError("NOT_FOUND", `No GitHub user is called "${login}".`);
    return data.user;
  };

  const loadYear = async (login: string, year: number, detail: Detail): Promise<Year> => {
    try {
      const user = await fromUser<{ year: YearNode }>(
        login,
        collection("year", year, yearFields(detail.repositories, detail.languages))
      );
      return toYear(year, user.year, includePrivate);
    } catch (error) {
      if (!isTooHeavy(error) || detail === LIGHT) throw error;
      return loadYear(login, year, detail === FULL ? REDUCED : LIGHT);
    }
  };

  const loadTotals = async (pairs: [login: string, year: number][]): Promise<YearTotals[]> => {
    const fields = pairs
      .map(
        ([login, year], i) =>
          `u${i}: user(login: ${JSON.stringify(login)}) { ${collection("c", year, `${TOTALS_FIELDS} contributionCalendar { totalContributions }`)} }`
      )
      .join(" ");
    try {
      const data = await transport.query<Record<string, { c: TotalsNode }>>(`query { ${RATE_LIMIT} ${fields} }`);
      return pairs.map(([, year], i) => toTotals(year, data[`u${i}`]!.c));
    } catch (error) {
      if (!isTooHeavy(error) || pairs.length === 1) throw error;
      const half = Math.ceil(pairs.length / 2);
      return (await Promise.all([loadTotals(pairs.slice(0, half)), loadTotals(pairs.slice(half))])).flat();
    }
  };

  async function totals(login: string, years: number[]): Promise<YearTotals[]>;
  async function totals(logins: string[], years: number[]): Promise<Record<string, YearTotals[]>>;
  async function totals(login: string | string[], years: number[]) {
    const logins = (Array.isArray(login) ? login : [login]).map(checkLogin);
    years.forEach(checkYear);
    const pairs = logins.flatMap((l) => years.map((y): [string, number] => [l, y]));
    const rows = (await Promise.all(chunk(pairs, TOTALS_PER_QUERY).map(loadTotals))).flat();
    if (!Array.isArray(login)) return rows;
    return Object.fromEntries(logins.map((l, i) => [l, rows.slice(i * years.length, (i + 1) * years.length)]));
  }

  const client: WrapGit = {
    usage: transport.usage,
    totals,

    async profile(login) {
      return toProfile(await fromUser<ProfileNode>(login, PROFILE_FIELDS));
    },

    async year(login, year) {
      return loadYear(login, checkYear(year), FULL);
    },

    async timeline(login) {
      const { years } = await client.profile(login);
      return Promise.all(years.map((year) => loadYear(login, year, REDUCED)));
    },

    async recap(login, year = new Date().getUTCFullYear()) {
      checkYear(year);
      const [profile, current, [previous]] = await Promise.all([
        client.profile(login),
        client.year(login, year),
        client.totals(login, [year - 1])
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

    async lifetime(login) {
      const [profile, years, repositories] = await Promise.all([client.profile(login), client.timeline(login), client.repositories(login)]);
      return lifetime({ profile, years, repositories });
    },

    async repositories(login, { limit = Infinity, affiliation = "owner", sort = "stars" } = {}) {
      const affiliations = affiliation === "all" ? "[OWNER, ORGANIZATION_MEMBER, COLLABORATOR]" : "[OWNER]";
      const privacy = includePrivate ? "" : "privacy: PUBLIC,";
      const found: Repository[] = [];
      let after: string | null = null;
      do {
        const { repositories }: { repositories: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: RepositoryNode[] } } =
          await fromUser(
            login,
            `repositories(first: ${Math.min(100, limit - found.length)}, after: ${JSON.stringify(after)}, ${privacy}
              ownerAffiliations: ${affiliations}, affiliations: ${affiliations}, orderBy: { field: ${SORT[sort]}, direction: DESC }) {
              pageInfo { hasNextPage endCursor } nodes { ${REPOSITORY_FIELDS} }
            }`
          );
        found.push(...repositories.nodes.map(toRepository));
        after = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null;
      } while (after && found.length < limit);
      return found;
    },

    async pinned(login) {
      const { pinnedItems } = await fromUser<{ pinnedItems: { nodes: RepositoryNode[] } }>(
        login,
        `pinnedItems(first: 6, types: [REPOSITORY]) { nodes { ... on Repository { ${REPOSITORY_FIELDS} } } }`
      );
      return pinnedItems.nodes.map(toRepository).filter((r) => includePrivate || !r.isPrivate);
    },

    async viewer() {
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
      } }`);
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
