# wrap-git

Typed GitHub profile and year-in-review data: contributions, streaks, languages, repositories and highlights. Zero dependencies, ESM and CommonJS, Node 18+.

```bash
npm install wrap-git
```

```ts
import { createWrapGit } from "wrap-git";

const git = createWrapGit({ token: process.env.GITHUB_TOKEN });

const recap = await git.recap("sindresorhus", 2025);

recap.year.total;             // 2661
recap.rhythm.longestStreak;   // { length: 82, start: "2025-08-26", end: "2025-11-15" }
recap.year.languages[0];      // { name: "JavaScript", share: 57.6, ... }
```

A token is required, because GitHub's GraphQL API has no anonymous access. A classic token with no scopes is enough for public data. Keep it on the server.

## Methods

| Method | Returns | Requests |
| --- | --- | --- |
| `profile(login)` | Identity, counts, stars, active years | 1 |
| `year(login, year)` | Daily counts, totals, repositories, languages, top pull request | 1 |
| `recap(login, year?)` | Profile, year, rhythm, change on the year before, rank | 3, in parallel |
| `timeline(login)` | Every year on record | 1 + one per year, in parallel |
| `lifetime(login)` | Every year joined into one record | `timeline` + `repositories`, in parallel |
| `totals(login \| logins, years)` | Yearly totals for one or many accounts | 1 per 10 account-years |
| `repositories(login, options?)` | Repositories, sorted and limited | 1 per 100 |
| `pinned(login)` | Pinned repositories | 1 |
| `viewer()` | The token's own account, and what the token can see | 1 |

`git.usage` reports requests, retries, cache hits and rate-limit points spent.

### Lifetime

```ts
const life = await git.lifetime("octocat");

life.total;                // every contribution on record
life.rhythm.longestStreak; // counted across year boundaries
life.years;                // one row per calendar year, with a running total
life.languages;            // each year weighed by its commits
life.milestones;           // dated: joined, first contribution, 1,000th, longest streak...
```

`life.days` is one unbroken line of days from the first active one to the last, and `life.quartiles` gives one scale for shading any year. If you already hold the years, `lifetime({ profile, years, repositories })` from `wrap-git/stats` does the same work without a request.

## Options

```ts
createWrapGit({
  token,
  includePrivate: false, // list private repositories the token can see
  timeout: 20_000,       // per attempt, in ms
  retries: 2,            // for network errors, 5xx and short rate limits
  concurrency: 6,
  cache: memoryCache(),  // any { get, set } store, or false
  cacheTtl: 300_000,
  endpoint,              // GitHub Enterprise
  fetch
});
```

## Statistics without a token

`wrap-git/stats` holds the pure functions, safe to use in the browser.

```ts
import { rhythm, longestStreak, lifetime, languageShares, rank } from "wrap-git/stats";
```

## Errors

Every failure is a `WrapGitError` with a `code`, and `httpStatus` and `retryAfter` when GitHub provides them.

`UNAUTHORIZED` · `FORBIDDEN` · `NOT_FOUND` · `RATE_LIMIT_EXCEEDED` · `QUERY_TOO_LARGE` · `BAD_REQUEST` · `GITHUB_API_ERROR` · `NETWORK_ERROR` · `TIMEOUT`

## Reading the numbers

- **`total` includes private work** when the account chooses to show it. `restricted` says how much of it GitHub counts without describing. Commits, pull requests, issues and reviews cover only the rest.
- **Languages are weighted by commits.** They show where the year's work went, not which repository is largest. GitHub lists at most 100 repositories a year.
- **`profile.stars`** covers the 100 most-starred public repositories.
- **`rank` is a heuristic** with fixed weights, not a measured position among GitHub users.
- **Private repository names** are left out unless `includePrivate` is set. Their work still counts towards totals and languages.

## Upgrading from 3.x

See the [changelog](./CHANGELOG.md#400).

## License

MIT © [Smachew Gedefaw](https://github.com/sgc93)
