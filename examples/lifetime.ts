// A whole GitHub history in a few lines, with no token.
//   node examples/lifetime.ts torvalds
import { createPublicWrapGit, WrapGitError } from "wrap-git";

const login = process.argv[2] ?? "octocat";
const git = createPublicWrapGit({ quiet: true });

try {
  const life = await git.lifetime(login);
  const { longestStreak } = life.rhythm;

  console.log(`${login} has ${life.total.toLocaleString("en")} contributions since ${life.firstDay ?? life.joined}.`);
  if (longestStreak.start) console.log(`Longest streak: ${longestStreak.length} days, from ${longestStreak.start} to ${longestStreak.end}.`);

  const most = Math.max(1, ...life.years.map((year) => year.total));
  for (const { year, total } of life.years) console.log(`${year} ${"█".repeat(Math.round((total / most) * 40))} ${total.toLocaleString("en")}`);
} catch (error) {
  if (!(error instanceof WrapGitError)) throw error;
  console.error(error.code === "NOT_FOUND" ? `GitHub has no account called ${login}.` : `${error.code}: ${error.message}`);
  process.exitCode = 1;
}
