import type { ProfileNode, RepositoryNode, TotalsNode, YearNode } from "./queries.ts";
import { toDays } from "./stats/calendar.ts";
import { languageShares } from "./stats/languages.ts";
import type { Profile, Repository, Year, YearTotals } from "./types.ts";

const FALLBACK_COLOR = "#8b8b8b";

const toLanguage = (node: { name: string; color: string | null } | null) =>
  node && { name: node.name, color: node.color ?? FALLBACK_COLOR };

export const toProfile = (node: ProfileNode): Profile => ({
  login: node.login,
  name: node.name,
  bio: node.bio,
  avatarUrl: node.avatarUrl,
  url: node.url,
  company: node.company,
  location: node.location,
  websiteUrl: node.websiteUrl,
  createdAt: node.createdAt,
  followers: node.followers.totalCount,
  following: node.following.totalCount,
  repositories: node.publicRepositories.totalCount,
  organizations: node.organizations.totalCount,
  contributedTo: node.repositoriesContributedTo.totalCount,
  pullRequests: node.pullRequests.totalCount,
  mergedPullRequests: node.mergedPullRequests.totalCount,
  issues: node.issues.totalCount,
  stars: node.publicRepositories.nodes.reduce((sum, r) => sum + (r?.stargazerCount ?? 0), 0),
  years: [...node.history.contributionYears].sort((a, b) => a - b)
});

export const toTotals = (year: number, node: TotalsNode): YearTotals => ({
  year,
  total: node.contributionCalendar.totalContributions,
  restricted: node.restrictedContributionsCount,
  commits: node.totalCommitContributions,
  pullRequests: node.totalPullRequestContributions,
  issues: node.totalIssueContributions,
  reviews: node.totalPullRequestReviewContributions
});

export const toYear = (year: number, node: YearNode, includePrivate: boolean): Year => {
  const visible = (repository: { isPrivate: boolean }) => includePrivate || !repository.isPrivate;
  const counts = node.contributionCalendar.weeks.flatMap((w) => w.contributionDays.map((d) => d.contributionCount));
  const active = node.commitContributionsByRepository;
  const pull = node.popularPullRequestContribution?.pullRequest;

  return {
    ...toTotals(year, node),
    days: toDays(counts, `${year}-01-01`),
    repositories: active
      .filter(({ repository }) => visible(repository))
      .map(({ contributions, repository }) => ({
        fullName: repository.nameWithOwner,
        url: repository.url,
        description: repository.description,
        stars: repository.stargazerCount,
        commits: contributions.totalCount,
        language: toLanguage(repository.primaryLanguage)
      }))
      .sort((a, b) => b.commits - a.commits),
    repositoryCount: node.totalRepositoriesWithContributedCommits,
    languages: languageShares(
      active.map(({ contributions, repository }) => ({
        weight: contributions.totalCount,
        languages: repository.languages.edges.map(({ size, node }) => ({ ...node, size }))
      }))
    ),
    created: node.repositoryContributions.nodes
      .filter((entry) => entry !== null)
      .filter(({ repository }) => visible(repository))
      .map(({ occurredAt, repository }) => ({
        fullName: repository.nameWithOwner,
        url: repository.url,
        stars: repository.stargazerCount,
        createdAt: occurredAt
      })),
    topPullRequest:
      pull && visible(pull.repository)
        ? {
            title: pull.title,
            url: pull.url,
            repository: pull.repository.nameWithOwner,
            merged: pull.merged,
            comments: pull.comments.totalCount,
            reactions: pull.reactions.totalCount
          }
        : null
  };
};

export const toRepository = (node: RepositoryNode): Repository => ({
  name: node.name,
  fullName: node.nameWithOwner,
  owner: node.owner.login,
  description: node.description,
  url: node.url,
  stars: node.stargazerCount,
  forks: node.forkCount,
  openIssues: node.issues.totalCount,
  isPrivate: node.isPrivate,
  isFork: node.isFork,
  language: toLanguage(node.primaryLanguage),
  topics: node.repositoryTopics.nodes.map((n) => n.topic.name),
  createdAt: node.createdAt,
  pushedAt: node.pushedAt
});
