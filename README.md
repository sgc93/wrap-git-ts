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

A classic token with no scopes is enough for public data. Keep it on the server. With no token at all, `createPublicWrapGit()` still reads calendars, profiles and public repositories.

## Without a token

`createPublicWrapGit()` reads what GitHub shows a signed-out visitor: the REST API for profiles and repositories, and the contributions page for calendars.

```ts
import { createPublicWrapGit } from "wrap-git";

const git = createPublicWrapGit();

const life = await git.lifetime("torvalds");

life.total;                // every contribution the profile shows
life.rhythm.longestStreak; // counted across year boundaries
```

| Method | Without a token | Requests |
| --- | --- | --- |
| `profile(login)` | Identity, followers and the public repository count. No organisations, pull request or issue counts, or stars | 1 to the API |
| `year(login, year)` | `year`, `total` and `days`. No split into commits, pull requests, issues and reviews, no repositories, no languages | 1 page |
| `timeline(login)` | The same, for every year since the account was created | 1 to the API + one page per year |
| `totals(login \| logins, years)` | `year` and `total` | 1 page per account-year |
| `recap(login, year?)` | Profile, year, rhythm and the change on the year before. No rank | 1 to the API + 2 pages |
| `lifetime(login)` | Days, rhythm, yearly rows, repositories and milestones. No split by kind, no languages, no most-committed repositories | `timeline` + `repositories` |
| `repositories(login, options?)` | Owned public repositories, in the same shape as with a token | 1 to the API per 100 |
| `pinned`, `viewer` | Not available | |

Results have their own types (`PublicProfile`, `PublicYear`, `PublicRecap`, `PublicLifetime`), where a field that needs a token is absent rather than zero. `git.mode` is `"public"` or `"token"`.

Use a token in anything you ship:

- **The limit is 60 API requests an hour for each network address**, shared with everything else at that address. A token gets 5,000. Calendar pages do not count against it, though GitHub may slow an address that asks for many.
- **The calendar comes from a web page, not an API.** If GitHub changes that page, calls fail with `PUBLIC_DATA_CHANGED` instead of returning wrong numbers, until wrap-git is updated.
- **A browser cannot read that page**, because GitHub sends no CORS header with it. Pass `calendarUrl: (login, year) => string`, pointing at a server of yours that returns the same HTML. Profiles and repositories work in a browser as they are.

The first public call prints one line saying so. `quiet: true` turns it off. The other options are those of `createWrapGit`, without `token`, `endpoint` and `includePrivate`.

An app that uses a token when it has one:

```ts
const git = token ? createWrapGit({ token }) : createPublicWrapGit();
```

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

`git.usage` reports requests, retries, cache hits, rate-limit points spent, and the hourly limit with what is left of it.

### Cancelling and skipped results

Every method takes `signal` and `onSkipped` as its last argument.

```ts
const totals = await git.totals(["gaearon", "no-such-account"], [2024, 2025], {
  signal: AbortSignal.timeout(5_000),
  onSkipped: (error, login) => console.warn(login, error.code)
});

Object.keys(totals); // ["gaearon"]
```

- **`signal`** ends the call with `ABORTED` and stops its request. If another call is waiting for the same request, it goes on for that one.
- **`onSkipped`** hears about an account that does not exist, when you asked `totals` for several, and about a repository the token may not see. The rest of the answer is kept. A repository can be reported by more than one request in `recap` and `lifetime`.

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
  concurrency: 6,        // requests at once; a short rate limit pauses them all
  cache: memoryCache(),  // any { get, set } store, or false
  cacheTtl: 300_000,
  endpoint,              // GitHub Enterprise
  fetch
});
```

## Statistics on their own

`wrap-git/stats` holds the pure functions, which make no requests and are safe to use in the browser.

```ts
import { rhythm, longestStreak, lifetime, publicLifetime, languageShares, rank } from "wrap-git/stats";
```

## Errors

Every failure is a `WrapGitError` with a `code`, and `httpStatus` and `retryAfter` when GitHub provides them.

`UNAUTHORIZED` · `FORBIDDEN` · `NOT_FOUND` · `RATE_LIMIT_EXCEEDED` · `QUERY_TOO_LARGE` · `BAD_REQUEST` · `GITHUB_API_ERROR` · `NETWORK_ERROR` · `TIMEOUT` · `ABORTED` · `PUBLIC_DATA_CHANGED`

## Examples

[`examples`](https://github.com/sgc93/wrap-git-ts/tree/main/examples) holds four short programs: a lifetime without a token, a year in review, several accounts side by side, and a calendar drawn as SVG. After `npm install` and `npm run build`, on Node 22.18 or later:

```bash
node examples/lifetime.ts torvalds
```

## Reading the numbers

- **`total` includes private work** when the account chooses to show it. `restricted` says how much of it GitHub counts without describing. Commits, pull requests, issues and reviews cover only the rest.
- **Languages are weighted by commits.** They show where the year's work went, not which repository is largest. GitHub lists at most 100 repositories a year.
- **`profile.stars`** covers the 100 most-starred public repositories, without any GitHub withholds.
- **`rank` is a heuristic** with fixed weights, not a measured position among GitHub users.
- **Private repository names** are left out unless `includePrivate` is set. Their work still counts towards totals and languages.
- **Public calendars are the profile page's**, which can differ a little from the API's. Of five account-years compared in December 2026, two matched exactly and three were within 1%, with single contributions falling on a neighbouring day.
- **Public `profile.years`** starts at the year the account was created and can include empty years.
- **Public `openIssues`** counts open pull requests too, as the REST API does.
- **Public language colours** come from a built-in table of about 150 languages, with grey for the rest.

## Upgrading from 3.x

See the [changelog](./CHANGELOG.md#400).

## License

MIT © [Smachew Gedefaw](https://github.com/sgc93)
