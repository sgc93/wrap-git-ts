import assert from "node:assert/strict";
import { test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import type { WrapGitError } from "../src/error.ts";
import { createPublicWrapGit } from "../src/public/client.ts";
import { calendarPage, fakeFetch, fakeGet, profileNode, repositoryNode, totalsNode, type Call } from "./helpers.ts";

const coded = (code: string) => (error: WrapGitError) => error.code === code;
const NOW = new Date().getUTCFullYear();

/** Totals as GitHub answers them: a missing account is null, with an error that names it. */
const totalsReply = ({ query }: Call) => {
  const users = [...query.matchAll(/(u\d+): user\(login: "([^"]+)"/g)].map(([, alias, login]) => ({ alias: alias!, login: login! }));
  const missing = users.filter((u) => u.login === "ghost");
  return {
    body: {
      data: Object.fromEntries(users.map((u) => [u.alias, u.login === "ghost" ? null : { c: totalsNode(5) }])),
      ...(missing.length && {
        errors: missing.map((u) => ({ type: "NOT_FOUND", path: [u.alias], message: "Could not resolve to a User with the login of 'ghost'." }))
      })
    }
  };
};

const SAML = "Resource protected by organization SAML enforcement.";
const withheld = (path: (string | number)[], type = "FORBIDDEN") => [{ type, path, message: SAML }];
const repositoriesReply = (nodes: unknown[], errors: unknown[]) => ({
  body: { data: { user: { repositories: { pageInfo: { hasNextPage: false, endCursor: "" }, nodes } } }, errors }
});

test("totals for several accounts keep the ones that exist and name the missing one once", async () => {
  const { fetch, calls } = fakeFetch(totalsReply);
  const git = createWrapGit({ token: "t", fetch });
  const skipped: [string, string][] = [];
  const onSkipped = (error: WrapGitError, login: string) => void skipped.push([login, error.code]);
  const result = await git.totals(["a", "ghost", "b"], [2023, 2024], { onSkipped });
  assert.deepEqual(Object.keys(result), ["a", "b"]);
  assert.deepEqual(result.b!.map((y) => [y.year, y.total]), [[2023, 5], [2024, 5]]);
  assert.deepEqual(skipped, [["ghost", "NOT_FOUND"]]);

  await git.totals(["a", "ghost", "b"], [2023, 2024], { onSkipped });
  assert.equal(calls.length, 1);
  assert.equal(skipped.length, 2);
});

test("totals for one missing account still fail", async () => {
  const { fetch } = fakeFetch(totalsReply);
  await assert.rejects(createWrapGit({ token: "t", fetch }).totals("ghost", [2024]), coded("NOT_FOUND"));
});

test("public totals for several accounts skip the missing one", async () => {
  const { fetch } = fakeGet((url) => (url.includes("/ghost/") ? { status: 404, body: "Not Found" } : { body: calendarPage(NOW - 1, () => 1) }));
  const git = createPublicWrapGit({ fetch, quiet: true });
  const skipped: string[] = [];
  const result = await git.totals(["a", "ghost"], [NOW - 1], { onSkipped: (_, login) => void skipped.push(login) });
  assert.deepEqual(Object.keys(result), ["a"]);
  assert.deepEqual(skipped, ["ghost"]);
  await assert.rejects(git.totals("ghost", [NOW - 1]), coded("NOT_FOUND"));
});

test("public totals still fail when GitHub does", async () => {
  const { fetch } = fakeGet((url) => (url.includes("/b/") ? { status: 500, body: "" } : { body: calendarPage(NOW - 1, () => 1) }));
  await assert.rejects(createPublicWrapGit({ fetch, quiet: true, retries: 0 }).totals(["a", "b"], [NOW - 1]), coded("GITHUB_API_ERROR"));
});

test("a repository GitHub withholds is dropped and reported, from the cache as well", async () => {
  const { fetch, calls } = fakeFetch(() =>
    repositoriesReply([repositoryNode("one", 2), null, repositoryNode("two", 1)], withheld(["user", "repositories", "nodes", 1]))
  );
  const git = createWrapGit({ token: "t", fetch });
  for (const times of [1, 2]) {
    const skipped: string[] = [];
    const found = await git.repositories("a", { onSkipped: (error, login) => void skipped.push(`${login} ${error.code} ${error.message}`) });
    assert.deepEqual(found.map((r) => r.name), ["one", "two"], `read ${times}`);
    assert.deepEqual(skipped, [`a FORBIDDEN ${SAML}`]);
  }
  assert.equal(calls.length, 1);
});

test("an error inside a withheld repository counts as that repository", async () => {
  const { fetch } = fakeFetch(() => repositoriesReply([null, repositoryNode("two", 1)], withheld(["user", "repositories", "nodes", 0, "issues"])));
  assert.deepEqual((await createWrapGit({ token: "t", fetch }).repositories("a")).map((r) => r.name), ["two"]);
});

test("a profile survives a withheld repository", async () => {
  const profile = { ...profileNode([2024]), publicRepositories: { totalCount: 2, nodes: [null, { stargazerCount: 7 }] } };
  const { fetch } = fakeFetch(() => ({ body: { data: { user: profile }, errors: withheld(["user", "publicRepositories", "nodes", 0]) } }));
  assert.equal((await createWrapGit({ token: "t", fetch }).profile("a")).stars, 7);
});

test("anything else missing is a failure, not a smaller answer", async () => {
  const kept = [repositoryNode("one", 2)];
  const cases: [unknown[], unknown[], string][] = [
    [kept, withheld(["user", "repositories", "nodes", 0, "description"]), "FORBIDDEN"],
    [[null, ...kept], withheld(["user", "repositories", "nodes", 0], "RESOURCE_LIMITS_EXCEEDED"), "QUERY_TOO_LARGE"],
    [[null, ...kept], [{ message: "Something went wrong." }], "BAD_REQUEST"]
  ];
  for (const [nodes, errors, expected] of cases) {
    const { fetch } = fakeFetch(() => repositoriesReply(nodes, errors));
    await assert.rejects(createWrapGit({ token: "t", fetch }).repositories("a"), coded(expected));
  }
  const refused = fakeFetch(() => ({ body: { data: { user: null }, errors: withheld(["user"]) } }));
  await assert.rejects(createWrapGit({ token: "t", fetch: refused.fetch }).profile("a"), coded("FORBIDDEN"));
});

test("points are counted when GitHub answers with an error", async () => {
  const rateLimit = { cost: 3, limit: 5000, remaining: 4990, resetAt: "2026-01-01T00:00:00Z" };
  const { fetch } = fakeFetch(() => ({ body: { data: { rateLimit, user: null }, errors: withheld(["user"], "NOT_FOUND") } }));
  const git = createWrapGit({ token: "t", fetch });
  await assert.rejects(git.profile("a"), coded("NOT_FOUND"));
  assert.deepEqual([git.usage.cost, git.usage.remaining], [3, 4990]);
});
