export interface Call {
  query: string;
  variables: Record<string, unknown>;
}

type Reply = { status?: number; headers?: Record<string, string>; body: unknown } | Error;

/** A `fetch` that answers from a function and records what it was asked. */
export const fakeFetch = (reply: (call: Call, index: number) => Reply) => {
  const calls: Call[] = [];
  const fetch = (async (_url: unknown, init: RequestInit) => {
    const call = JSON.parse(init.body as string) as Call;
    const result = reply(call, calls.push(call) - 1);
    if (result instanceof Error) throw result;
    return new Response(result.body === undefined ? "" : JSON.stringify(result.body), { status: result.status ?? 200, headers: result.headers });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
};

const count = (totalCount: number) => ({ totalCount });

export const totalsNode = (total: number, restricted = 0) => ({
  restrictedContributionsCount: restricted,
  totalCommitContributions: total - restricted,
  totalPullRequestContributions: 0,
  totalIssueContributions: 0,
  totalPullRequestReviewContributions: 0,
  contributionCalendar: { totalContributions: total }
});

const repository = (name: string, isPrivate: boolean, language: string) => ({
  nameWithOwner: name,
  url: `https://github.com/${name}`,
  description: null,
  isPrivate,
  stargazerCount: 3,
  primaryLanguage: { name: language, color: "#123456" },
  languages: { edges: [{ size: 100, node: { name: language, color: "#123456" } }] }
});

export const yearNode = () => ({
  ...totalsNode(10),
  totalRepositoriesWithContributedCommits: 2,
  contributionCalendar: {
    totalContributions: 10,
    weeks: [{ contributionDays: [{ contributionCount: 4 }, { contributionCount: 6 }] }, { contributionDays: [{ contributionCount: 0 }] }]
  },
  commitContributionsByRepository: [
    { contributions: count(2), repository: repository("a/open", false, "Go") },
    { contributions: count(8), repository: repository("a/secret", true, "Rust") }
  ],
  repositoryContributions: {
    nodes: [null, { occurredAt: "2024-02-01T00:00:00Z", repository: { nameWithOwner: "a/secret", url: "", isPrivate: true, stargazerCount: 0 } }]
  },
  popularPullRequestContribution: null
});

export const profileNode = (years: number[]) => ({
  login: "a",
  name: "A",
  bio: null,
  avatarUrl: "",
  url: "",
  company: null,
  location: null,
  websiteUrl: null,
  createdAt: "2020-01-01T00:00:00Z",
  followers: count(1),
  following: count(1),
  publicRepositories: { totalCount: 1, nodes: [{ stargazerCount: 7 }] },
  organizations: count(0),
  repositoriesContributedTo: count(1),
  pullRequests: count(1),
  mergedPullRequests: count(1),
  issues: count(1),
  history: { contributionYears: years }
});

export interface GetCall {
  url: string;
  headers: Record<string, string>;
}

/** A `fetch` for plain GETs: answers by URL and records what it was asked. */
export const fakeGet = (reply: (url: string, index: number) => Reply) => {
  const calls: GetCall[] = [];
  const fetch = (async (url: unknown, init: RequestInit) => {
    const result = reply(String(url), calls.push({ url: String(url), headers: init.headers as Record<string, string> }) - 1);
    if (result instanceof Error) throw result;
    return new Response(typeof result.body === "string" ? result.body : JSON.stringify(result.body), { status: result.status ?? 200, headers: result.headers });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
};

const DAY_MS = 86_400_000;
const said = (count: number) => (count === 0 ? "No contributions" : `${count.toLocaleString("en-US")} contribution${count === 1 ? "" : "s"}`);

/**
 * A contributions page in the shape GitHub served in December 2026: one table row per weekday, and each
 * day's count in a tooltip tied to its cell by id. `skip` leaves a day's cell or tooltip out.
 */
export const calendarPage = (year: number, count: (date: string) => number, skip: { cell?: string; tip?: string } = {}): string => {
  const start = Date.UTC(year, 0, 1);
  const first = new Date(start).getUTCDay();
  const rows: string[][] = Array.from({ length: 7 }, () => []);
  for (let time = start; new Date(time).getUTCFullYear() === year; time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    const weekday = new Date(time).getUTCDay();
    const id = `contribution-day-component-${weekday}-${Math.floor((first + (time - start) / DAY_MS) / 7)}`;
    const n = count(date);
    const level = n === 0 ? 0 : Math.min(4, Math.ceil(n / 5));
    const cell = `<td tabindex="0" data-ix="0" aria-selected="false" aria-describedby="contribution-graph-legend-level-${level}" style="width: 10px" data-date="${date}" id="${id}" data-level="${level}" role="gridcell" data-view-component="true" class="ContributionCalendar-day"></td>`;
    const tip = `<tool-tip style="pointer-events: none;" id="tooltip-${id}" for="${id}" popover="manual" data-direction="n" data-type="label" data-view-component="true" class="sr-only position-absolute">${said(n)} on January 1st.</tool-tip>`;
    rows[weekday]!.push(`${skip.cell === date ? "" : cell}\n${skip.tip === date ? "" : tip}`);
  }
  return `<div class="js-yearly-contributions"><h2 id="js-contribution-activity-description">contributions in ${year}</h2>
<table class="ContributionCalendar-grid js-calendar-graph-table"><tbody>
${rows.map((row) => `<tr style="height: 10px">\n${row.join("\n")}\n</tr>`).join("\n")}
</tbody></table></div>`;
};

export const restUser = (login: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  login,
  type: "User",
  name: "A",
  bio: null,
  avatar_url: `https://avatars.githubusercontent.com/${login}`,
  html_url: `https://github.com/${login}`,
  company: null,
  blog: "",
  location: "Earth",
  created_at: createdAt,
  followers: 3,
  following: 2,
  public_repos: 2,
  ...extra
});

export const restRepository = (name: string, stars: number, extra: Record<string, unknown> = {}) => ({
  name,
  full_name: `a/${name}`,
  owner: { login: "a" },
  description: null,
  html_url: `https://github.com/a/${name}`,
  stargazers_count: stars,
  forks_count: 0,
  open_issues_count: 0,
  private: false,
  fork: false,
  language: "TypeScript",
  topics: ["x"],
  created_at: "2024-03-01T00:00:00Z",
  pushed_at: "2024-06-01T00:00:00Z",
  ...extra
});

export const repositoryNode = (name: string, stars: number) => ({
  name,
  nameWithOwner: `a/${name}`,
  description: null,
  url: `https://github.com/a/${name}`,
  stargazerCount: stars,
  forkCount: 0,
  isPrivate: false,
  isFork: false,
  createdAt: "2024-03-01T00:00:00Z",
  pushedAt: null,
  owner: { login: "a" },
  primaryLanguage: null,
  issues: count(0),
  repositoryTopics: { nodes: [] }
});
