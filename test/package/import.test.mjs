import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import * as main from "wrap-git";
import * as stats from "wrap-git/stats";

const require = createRequire(import.meta.url);

test("import and require give the same names", () => {
  assert.deepEqual(Object.keys(main).sort(), ["WrapGitError", "createPublicWrapGit", "createWrapGit", "memoryCache"]);
  assert.deepEqual(Object.keys(require("wrap-git")).sort(), Object.keys(main).sort());
  assert.deepEqual(Object.keys(require("wrap-git/stats")).sort(), Object.keys(stats).sort());
  assert.equal(stats.longestStreak([{ date: "2026-01-01", count: 2 }, { date: "2026-01-02", count: 1 }]).length, 2);
});

test("only the documented paths can be loaded", async () => {
  assert.match(require("wrap-git/package.json").version, /^\d+\.\d+\.\d+/);
  await assert.rejects(import("wrap-git/dist/index.js"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
});
