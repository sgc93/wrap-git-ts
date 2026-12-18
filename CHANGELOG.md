# Changelog

## 4.2.0

### Added

- `createPublicWrapGit()`: a client that needs no token. It reads profiles and repositories from the REST API and calendars from the public contributions page, and offers `profile`, `year`, `timeline`, `totals`, `recap`, `lifetime` and `repositories` with narrower `Public*` result types.
- `publicLifetime` in `wrap-git/stats`: a lifetime from daily counts and repositories alone.
- `mode` on both clients, and `usage.limit`.
- The error code `PUBLIC_DATA_CHANGED`, for a public page that no longer reads as expected.
- `npm run test:live`, which checks the public sources against GitHub itself.

### Changed

- Without a token, `createWrapGit` now points to `createPublicWrapGit()` in its `UNAUTHORIZED` message.

## 4.1.0

### Added

- `lifetime(login)`: every year joined into one record, with streaks and breaks that cross a new year, a running total per year, languages weighed by each year's commits, repositories and dated milestones.
- `lifetime` in `wrap-git/stats`, the same work from years you already hold.

## 4.0.0

A rewrite around a single client. A full recap now takes 3 requests in parallel instead of 9 to 33 in sequence.

### Fixed

- The yearly recap always counted commits from 2025.
- Pull requests and issues were swapped when calculating rank.
- Languages by year included repositories the account had not committed to that year.
- Languages could be given another language's colour.
- Every failure, including an invalid token, was reported as "No internet".
- Activity for the current year used a malformed date range.
- `module` pointed to a file that was not published, and CommonJS was not supported.

### Added

- `timeline`, `totals` for many accounts at once, and `viewer`.
- Retries, timeouts, caching, request sharing, a concurrency limit and usage reporting.
- Restricted contributions, current streak, longest break, weekend share and top pull request.
- `wrap-git/stats`, pure functions that need no token.

### Upgrading

| 3.x | 4.0 |
| --- | --- |
| `getGitHubUser(login, token)` | `git.profile(login)` |
| `getGitHubYearlyRecap(login, year, token)` | `git.recap(login, year)` |
| `getGitHubYearlyContributions(login, year, token)` | `git.year(login, year)` and `rhythm(days)` |
| `getGitHubContributions(login, from, token)` | `git.totals(login, years)` |
| `getGitHubContributionTypesPerYear(login, from, token)` | `git.totals(login, years)` |
| `getGitHubCommits(login, from, token)` | `git.totals(login, years)`, `commits` |
| `getMonthlyContributions(days, total)` | `rhythm(days).months` |
| `getGitHubLanguages(login, token)` | `git.timeline(login)`, `languages` |
| `getGitHubLanguagesByYear(login, year, token)` | `git.year(login, year)`, `languages` |
| `getGitHubRepos(login, token)` | `git.repositories(login)` |
| `getGitHubPinnedRepos(login, token)` | `git.pinned(login)` |

Estimated lines of code are gone, because they were derived from file sizes rather than counted.
Commit counts now come from the contribution calendar instead of commit search, so they can differ from 3.x.
