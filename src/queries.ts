export const RATE_LIMIT = `rateLimit { cost limit remaining resetAt }`;

export const PROFILE_FIELDS = `
  login name bio avatarUrl url company location websiteUrl createdAt
  followers { totalCount }
  following { totalCount }
  publicRepositories: repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, orderBy: { field: STARGAZERS, direction: DESC }) {
    totalCount nodes { stargazerCount }
  }
  organizations { totalCount }
  repositoriesContributedTo(contributionTypes: [COMMIT, PULL_REQUEST, ISSUE, REPOSITORY]) { totalCount }
  pullRequests { totalCount }
  mergedPullRequests: pullRequests(states: MERGED) { totalCount }
  issues { totalCount }
  history: contributionsCollection { contributionYears }
`;

export const TOTALS_FIELDS = `
  restrictedContributionsCount
  totalCommitContributions
  totalPullRequestContributions
  totalIssueContributions
  totalPullRequestReviewContributions
`;

export const REPOSITORY_FIELDS = `
  name nameWithOwner description url stargazerCount forkCount isPrivate isFork createdAt pushedAt
  owner { login }
  primaryLanguage { name color }
  issues(states: OPEN) { totalCount }
  repositoryTopics(first: 10) { nodes { topic { name } } }
`;

export const yearFields = (maxRepositories: number, maxLanguages: number): string => `
  ${TOTALS_FIELDS}
  totalRepositoriesWithContributedCommits
  contributionCalendar { totalContributions weeks { contributionDays { contributionCount } } }
  commitContributionsByRepository(maxRepositories: ${maxRepositories}) {
    contributions { totalCount }
    repository {
      nameWithOwner url description isPrivate stargazerCount
      primaryLanguage { name color }
      languages(first: ${maxLanguages}, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
    }
  }
  repositoryContributions(first: 50) {
    nodes { occurredAt repository { nameWithOwner url isPrivate stargazerCount } }
  }
  popularPullRequestContribution {
    pullRequest {
      title url merged
      comments { totalCount }
      reactions { totalCount }
      repository { nameWithOwner isPrivate }
    }
  }
`;

export const collection = (alias: string, year: number, fields: string): string =>
  `${alias}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") { ${fields} }`;

interface Count {
  totalCount: number;
}

interface LanguageNode {
  name: string;
  color: string | null;
}

export interface ProfileNode {
  login: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string;
  url: string;
  company: string | null;
  location: string | null;
  websiteUrl: string | null;
  createdAt: string;
  followers: Count;
  following: Count;
  publicRepositories: Count & { nodes: ({ stargazerCount: number } | null)[] };
  organizations: Count;
  repositoriesContributedTo: Count;
  pullRequests: Count;
  mergedPullRequests: Count;
  issues: Count;
  history: { contributionYears: number[] };
}

export interface TotalsNode {
  restrictedContributionsCount: number;
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalIssueContributions: number;
  totalPullRequestReviewContributions: number;
  contributionCalendar: { totalContributions: number };
}

export interface YearNode extends TotalsNode {
  totalRepositoriesWithContributedCommits: number;
  contributionCalendar: {
    totalContributions: number;
    weeks: { contributionDays: { contributionCount: number }[] }[];
  };
  commitContributionsByRepository: {
    contributions: Count;
    repository: {
      nameWithOwner: string;
      url: string;
      description: string | null;
      isPrivate: boolean;
      stargazerCount: number;
      primaryLanguage: LanguageNode | null;
      languages: { edges: { size: number; node: LanguageNode }[] };
    };
  }[];
  repositoryContributions: {
    nodes: ({
      occurredAt: string;
      repository: { nameWithOwner: string; url: string; isPrivate: boolean; stargazerCount: number };
    } | null)[];
  };
  popularPullRequestContribution: {
    pullRequest: {
      title: string;
      url: string;
      merged: boolean;
      comments: Count;
      reactions: Count;
      repository: { nameWithOwner: string; isPrivate: boolean };
    };
  } | null;
}

export interface RepositoryNode {
  name: string;
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  isPrivate: boolean;
  isFork: boolean;
  createdAt: string;
  pushedAt: string | null;
  owner: { login: string };
  primaryLanguage: LanguageNode | null;
  issues: Count;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
}
