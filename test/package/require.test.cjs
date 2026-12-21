const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createWrapGit, WrapGitError } = require("wrap-git");

test("a required client works and throws its own error class", async () => {
  const git = createWrapGit({ token: "t", retries: 0, fetch: async () => new Response("{}", { status: 401 }) });
  await assert.rejects(git.profile("octocat"), (error) => error instanceof WrapGitError && error.code === "UNAUTHORIZED");
});
