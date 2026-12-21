import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import type { WrapGitError } from "../src/error.ts";
import { createPublicWrapGit } from "../src/public/client.ts";
import { calendarPage, fakeGet, restRepository, restUser } from "./helpers.ts";

const NOW = new Date().getUTCFullYear();
const perDay = (year: number) => (year === NOW - 1 ? 1 : 2);

const answer = (url: string): { status?: number; headers?: Record<string, string>; body: unknown } => {
  const page = /users\/([^/]+)\/contributions\?from=(\d{4})/.exec(url);
  if (page) return page[1] === "ghost" ? { status: 404, body: "Not Found" } : { body: calendarPage(Number(page[2]), () => perDay(Number(page[2]))) };
  if (url.includes("/repos?"))
    return { body: [restRepository("small", 1), restRepository("big", 9, { language: "Brainfuck" }), restRepository("copy", 50, { fork: true })] };
  if (url.endsWith("/users/ghost")) return { status: 404, body: { message: "Not Found" } };
  if (url.endsWith("/users/acme")) return { body: restUser("acme", "2020-01-01T00:00:00Z", { type: "Organization" }) };
  return { headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "59", "x-ratelimit-reset": "1900000000" }, body: restUser("a", `${NOW - 2}-05-01T00:00:00Z`) };
};

const open = (reply = answer) => {
  const { fetch, calls } = fakeGet(reply);
  return { git: createPublicWrapGit({ fetch, quiet: true }), calls };
};

const coded = (code: string) => (error: WrapGitError) => error.code === code;

test("the note about a token is printed once, and not at all when quiet", async () => {
  const info = mock.method(console, "info", () => {});
  await open().git.profile("a");
  assert.equal(info.mock.callCount(), 0);
  const { fetch } = fakeGet(answer);
  await createPublicWrapGit({ fetch }).profile("a");
  await createPublicWrapGit({ fetch }).profile("a");
  assert.equal(info.mock.callCount(), 1);
  assert.match(String(info.mock.calls[0]!.arguments[0]), /createWrapGit\(\{ token \}\)/);
  info.mock.restore();
});

test("profile comes from the REST API with no token sent", async () => {
  const { git, calls } = open();
  const profile = await git.profile("a");
  assert.equal(calls[0]!.url, "https://api.github.com/users/a");
  assert.equal("Authorization" in calls[0]!.headers, false);
  assert.deepEqual(profile.years, [NOW - 2, NOW - 1, NOW]);
  assert.deepEqual([profile.login, profile.websiteUrl, profile.repositories, profile.followers], ["a", null, 2, 3]);
  assert.equal("pullRequests" in profile, false);
  assert.deepEqual([git.usage.limit, git.usage.remaining, git.usage.cost], [60, 59, 1]);
  assert.equal(git.mode, "public");
});

test("a missing account and an organisation are both not found", async () => {
  const { git } = open();
  await assert.rejects(git.profile("ghost"), (error: WrapGitError) => error.code === "NOT_FOUND" && /No GitHub user is called "ghost"/.test(error.message));
  await assert.rejects(git.year("ghost", NOW - 1), coded("NOT_FOUND"));
  await assert.rejects(git.profile("acme"), coded("NOT_FOUND"));
  await assert.rejects(git.profile("not a login"), coded("BAD_REQUEST"));
});

test("year reads the contributions page, or the address calendarUrl gives", async () => {
  const { git, calls } = open();
  const year = await git.year("a", NOW - 1);
  assert.equal(calls[0]!.url, `https://github.com/users/a/contributions?from=${NOW - 1}-01-01&to=${NOW - 1}-12-31`);
  assert.equal(year.total, year.days.length);
  assert.deepEqual(Object.keys(year), ["year", "total", "days"]);

  const relay = fakeGet(answer);
  await createPublicWrapGit({ fetch: relay.fetch, quiet: true, calendarUrl: (login, y) => `https://example.test/users/${login}/contributions?from=${y}` }).year("a", NOW - 1);
  assert.equal(relay.calls[0]!.url, `https://example.test/users/a/contributions?from=${NOW - 1}`);
});

test("repositories are the public ones, in the order asked for", async () => {
  const { git } = open();
  const repositories = await git.repositories("a", { limit: 2 });
  assert.deepEqual(repositories.map((r) => [r.name, r.stars]), [["copy", 50], ["big", 9]]);
  assert.deepEqual(repositories[1]!.language, { name: "Brainfuck", color: "#8b8b8b" });
  assert.deepEqual((await git.repositories("a"))[2]!.language, { name: "TypeScript", color: "#3178c6" });
});

test("repositories follow every page when ordered by stars", async () => {
  const { git, calls } = open((url) =>
    url.includes("/repos?")
      ? { body: url.endsWith("&page=1") ? Array.from({ length: 100 }, (_, i) => restRepository(`r${i}`, i)) : [restRepository("last", 500)] }
      : answer(url)
  );
  assert.equal((await git.repositories("a", { limit: 1 }))[0]!.name, "last");
  assert.equal(calls.length, 2);
  // Any other order can stop at the first page that fills the limit.
  await git.repositories("a", { limit: 5, sort: "created" });
  assert.equal(calls.length, 3);
  assert.match(calls[2]!.url, /sort=created&direction=desc/);
});

test("the hourly limit is reported with what a token changes", async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 1800);
  const { git } = open(() => ({
    status: 403,
    headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset },
    body: { message: "API rate limit exceeded for 203.0.113.1." }
  }));
  await assert.rejects(
    git.profile("a"),
    (error: WrapGitError) => error.code === "RATE_LIMIT_EXCEEDED" && /60 API requests an hour/.test(error.message) && error.retryAfter! > 1000
  );
  assert.equal(git.usage.remaining, 0);
});

test("recap reads the year against the one before", async () => {
  const { git } = open();
  const recap = await git.recap("a", NOW - 1);
  assert.equal(recap.year.total, recap.year.days.length);
  assert.equal(recap.rhythm.longestStreak.length, recap.year.days.length);
  assert.equal(recap.previous.year, NOW - 2);
  assert.equal(recap.growth, -50);
  assert.equal("rank" in recap, false);
});

test("lifetime joins every year since the account was created", async () => {
  const { git, calls } = open();
  const life = await git.lifetime("a");
  assert.deepEqual(life.years.map((y) => y.year), [NOW - 2, NOW - 1, NOW]);
  assert.equal(life.total, life.years.reduce((sum, y) => sum + y.total, 0));
  assert.equal(life.firstDay, `${NOW - 2}-01-01`);
  assert.deepEqual([life.repositories.owned, life.repositories.forks, life.repositories.stars], [2, 1, 10]);
  assert.deepEqual(life.repositories.mostStarred.map((r) => r.name), ["big", "small"]);
  assert.equal("languages" in life || "commits" in life || "mostCommitted" in life.repositories, false);
  // One profile, one page of repositories and one page per year.
  assert.equal(calls.length, 5);
});

test("totals answer for one account or several", async () => {
  const { git } = open();
  assert.deepEqual(await git.totals("a", [NOW - 2]), [{ year: NOW - 2, total: (await git.year("a", NOW - 2)).total }]);
  assert.deepEqual(Object.keys(await git.totals(["a", "b"], [NOW - 1])), ["a", "b"]);
});

test("without a token the token client says where public data is", async () => {
  const git = createWrapGit();
  assert.equal(git.mode, "token");
  await assert.rejects(git.profile("a"), (error: WrapGitError) => error.code === "UNAUTHORIZED" && /createPublicWrapGit\(\)/.test(error.message));
});

test("an API answer that is not JSON is GitHub's failure, not a crash", async () => {
  const { fetch } = fakeGet(() => ({ body: "<html>Unicorn!</html>" }));
  await assert.rejects(createPublicWrapGit({ fetch, quiet: true, retries: 0 }).profile("a"), { code: "GITHUB_API_ERROR" });
});

test("a browser is told how to reach the calendar", async (t) => {
  Object.assign(globalThis, { document: {} });
  t.after(() => Reflect.deleteProperty(globalThis, "document"));
  const { fetch } = fakeGet(() => new TypeError("Failed to fetch"));
  await assert.rejects(createPublicWrapGit({ fetch, quiet: true, retries: 0 }).year("a", 2024), { code: "NETWORK_ERROR", message: /calendarUrl/ });
});
