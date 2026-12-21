import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicWrapGit } from "../../src/index.ts";

// Reads github.com, so it is kept out of `npm test`. Run it with `npm run test:live`.
const git = createPublicWrapGit({ quiet: true });
const LOGIN = "torvalds";

test("GitHub's contributions page still reads", async () => {
  const year = await git.year(LOGIN, new Date().getUTCFullYear() - 1);
  assert.ok(year.days.length >= 365);
  assert.ok(year.total > 0);
});

test("the REST API still answers without a token", async () => {
  const profile = await git.profile(LOGIN);
  assert.equal(profile.login, LOGIN);
  assert.equal((await git.repositories(LOGIN, { limit: 1 })).length, 1);
});
