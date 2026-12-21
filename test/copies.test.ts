import assert from "node:assert/strict";
import { test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import { createPublicWrapGit } from "../src/public/client.ts";
import { calendarPage, fakeFetch, fakeGet, profileNode, repositoryNode, restRepository, restUser, yearNode, type Call } from "./helpers.ts";

const NOW = new Date().getUTCFullYear();

/** Overwrites every value it can reach. */
const spoil = (value: unknown): void => {
  if (value === null || typeof value !== "object") return;
  const object = value as Record<string, unknown>;
  for (const key of Object.keys(object)) {
    spoil(object[key]);
    object[key] = "spoiled";
  }
};

const unspoiled = async (name: string, read: () => Promise<unknown>) => {
  const [mine, yours] = await Promise.all([read(), read()]);
  const before = JSON.stringify(mine);
  spoil(yours);
  assert.equal(JSON.stringify(mine), before, `${name}, asked for at the same time`);
  assert.equal(JSON.stringify(await read()), before, `${name}, from the cache`);
};

test("what one caller does to a public result reaches nobody else", async () => {
  const { fetch } = fakeGet((url) => {
    if (url.includes("/contributions?")) return { body: calendarPage(Number(/from=(\d{4})/.exec(url)![1]), () => 1) };
    return { body: url.includes("/repos?") ? [restRepository("one", 1)] : restUser("a", `${NOW - 1}-05-01T00:00:00Z`) };
  });
  const git = createPublicWrapGit({ fetch, quiet: true });
  await unspoiled("year", () => git.year("a", NOW - 1));
  await unspoiled("timeline", () => git.timeline("a"));
  await unspoiled("profile", () => git.profile("a"));
  await unspoiled("repositories", () => git.repositories("a"));
  await unspoiled("recap", () => git.recap("a", NOW));
  await unspoiled("lifetime", () => git.lifetime("a"));
});

test("what one caller does to a result reaches nobody else", async () => {
  const { fetch } = fakeFetch(({ query }: Call) => {
    if (query.includes("contributionYears")) return { body: { data: { user: profileNode([2023, 2024]) } } };
    if (query.includes("year: contributionsCollection")) return { body: { data: { user: { year: yearNode() } } } };
    return { body: { data: { user: { repositories: { pageInfo: { hasNextPage: false, endCursor: "" }, nodes: [repositoryNode("one", 1)] } } } } };
  });
  const git = createWrapGit({ token: "t", fetch });
  await unspoiled("profile", () => git.profile("a"));
  await unspoiled("timeline", () => git.timeline("a"));
  await unspoiled("repositories", () => git.repositories("a"));
  await unspoiled("lifetime", () => git.lifetime("a"));
});
