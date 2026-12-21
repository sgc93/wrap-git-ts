// Several accounts side by side, skipping any that do not exist and giving up after ten seconds.
//   node examples/team.ts gaearon sindresorhus no-such-account-here
import { createPublicWrapGit, createWrapGit } from "wrap-git";

const logins = process.argv.slice(2);
const year = new Date().getUTCFullYear() - 1;
const token = process.env.GITHUB_TOKEN;
const git = token ? createWrapGit({ token }) : createPublicWrapGit({ quiet: true });

const totals = await git.totals(logins, [year - 1, year], {
  signal: AbortSignal.timeout(10_000),
  onSkipped: (error, login) => {
    console.warn(`Skipped ${login}: ${error.code}`);
  }
});

console.table(Object.fromEntries(Object.entries(totals).map(([login, years]) => [login, Object.fromEntries(years.map((y) => [y.year, y.total]))])));
