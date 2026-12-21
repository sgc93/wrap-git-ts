// One year in review, with a token for languages, repositories and the kinds of work.
//   GITHUB_TOKEN=... node examples/recap.ts sindresorhus 2025
import { createWrapGit } from "wrap-git";

const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("Set GITHUB_TOKEN. A classic token with no scopes is enough.");

const login = process.argv[2] ?? "octocat";
const year = Number(process.argv[3] ?? new Date().getUTCFullYear() - 1);
const git = createWrapGit({ token });
const recap = await git.recap(login, year);

console.log(`${login} in ${year}: ${recap.year.total} contributions on ${recap.rhythm.activeDays} days`);
if (recap.growth !== null) console.log(`Against the year before: ${recap.growth > 0 ? "+" : ""}${recap.growth}%`);
console.log(`Languages: ${recap.year.languages.slice(0, 3).map((language) => `${language.name} ${language.share}%`).join(", ")}`);
for (const repository of recap.year.repositories.slice(0, 5)) console.log(`  ${repository.commits} commits to ${repository.fullName}`);
console.log(`${git.usage.requests} requests`);
