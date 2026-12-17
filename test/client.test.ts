import assert from "node:assert/strict";
import { test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import type { WrapGitError } from "../src/error.ts";
import { fakeFetch, profileNode, totalsNode, yearNode, type Call } from "./helpers.ts";

const tooLarge = { body: { errors: [{ message: "Resource limits for this query exceeded." }] } };

const answer = (call: Call): { body: unknown } => {
  if (call.query.includes("contributionYears")) return { body: { data: { user: profileNode([2024, 2023, 2022, 2021]) } } };
  if (call.query.includes("year: contributionsCollection")) return { body: { data: { user: { year: yearNode() } } } };
  const users = [...call.query.matchAll(/(u\d+): user/g)].map((m) => m[1]!);
  return { body: { data: Object.fromEntries(users.map((u) => [u, { c: totalsNode(5, 1) }])) } };
};

test("year keeps private names out but counts the work", async () => {
  const { fetch } = fakeFetch(answer);
  const year = await createWrapGit({ token: "t", fetch }).year("a", 2024);
  assert.deepEqual(year.repositories.map((r) => r.fullName), ["a/open"]);
  assert.equal(year.repositoryCount, 2);
  assert.deepEqual(year.created, []);
  assert.deepEqual(year.languages.map((l) => [l.name, l.share]), [["Rust", 80], ["Go", 20]]);
  assert.deepEqual(year.days.map((d) => d.date), ["2024-01-01", "2024-01-02", "2024-01-03"]);
});

test("includePrivate lists private repositories", async () => {
  const { fetch } = fakeFetch(answer);
  const year = await createWrapGit({ token: "t", fetch, includePrivate: true }).year("a", 2024);
  assert.deepEqual(year.repositories.map((r) => r.fullName), ["a/secret", "a/open"]);
});

test("timeline returns every year in order", async () => {
  const { fetch, calls } = fakeFetch(answer);
  const years = await createWrapGit({ token: "t", fetch }).timeline("a");
  assert.deepEqual(years.map((y) => y.year), [2021, 2022, 2023, 2024]);
  assert.equal(calls.length, 5);
});

test("a year too heavy at full size is read with fewer repositories", async () => {
  const { fetch, calls } = fakeFetch((call) => (call.query.includes("maxRepositories: 100") ? tooLarge : answer(call)));
  await createWrapGit({ token: "t", fetch }).year("a", 2024);
  assert.equal(calls.length, 2);
});

test("a year GitHub keeps dropping is read at the lightest size", async () => {
  const { fetch } = fakeFetch((call) => (call.query.includes("maxRepositories: 8)") ? answer(call) : { status: 499, body: undefined }));
  const year = await createWrapGit({ token: "t", fetch, retries: 0 }).year("a", 2024);
  assert.equal(year.total, 10);
});

test("totals batches many accounts and groups them by login", async () => {
  const { fetch, calls } = fakeFetch(answer);
  const result = await createWrapGit({ token: "t", fetch }).totals(["a", "b", "c"], Array.from({ length: 10 }, (_, i) => 2015 + i));
  assert.equal(calls.length, 3);
  assert.deepEqual(Object.keys(result), ["a", "b", "c"]);
  assert.equal(result.c!.length, 10);
  assert.equal(result.c![9]!.year, 2024);
  assert.equal(result.a![0]!.restricted, 1);
});

test("a totals batch GitHub abandons is split until it fits", async () => {
  const { fetch } = fakeFetch((call) => (call.query.includes("u3: user") ? tooLarge : answer(call)));
  const rows = await createWrapGit({ token: "t", fetch }).totals("a", [2018, 2019, 2020, 2021, 2022, 2023, 2024]);
  assert.deepEqual(rows.map((r) => r.year), [2018, 2019, 2020, 2021, 2022, 2023, 2024]);
});

test("recap asks for the year it was given", async () => {
  const { fetch, calls } = fakeFetch(answer);
  const recap = await createWrapGit({ token: "t", fetch }).recap("a", 2023);
  assert.equal(recap.year.year, 2023);
  assert.equal(recap.previous.year, 2022);
  assert.equal(recap.growth, 100);
  assert.equal(recap.profile.stars, 7);
  assert.equal(recap.rhythm.longestStreak.length, 2);
  assert.equal(calls.length, 3);
});

test("bad input is rejected before any request", async () => {
  const { fetch, calls } = fakeFetch(answer);
  const git = createWrapGit({ token: "t", fetch });
  const bad = (error: WrapGitError) => error.code === "BAD_REQUEST";
  await assert.rejects(git.profile('a") { x }'), bad);
  await assert.rejects(git.year("a", 1999), bad);
  await assert.rejects(git.recap("a", 2999), bad);
  assert.equal(calls.length, 0);
});
