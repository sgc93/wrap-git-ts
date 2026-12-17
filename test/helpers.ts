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
