// Draws one year's contribution calendar as an SVG, shaded on the account's own scale.
//   node examples/calendar-svg.ts gaearon 2025 > calendar.svg
import { createPublicWrapGit } from "wrap-git";

const login = process.argv[2] ?? "octocat";
const year = Number(process.argv[3] ?? new Date().getUTCFullYear() - 1);
const { days } = await createPublicWrapGit({ quiet: true }).year(login, year);

const active = days.map((day) => day.count).filter(Boolean).sort((a, b) => a - b);
const quartiles = [0.25, 0.5, 0.75].map((share) => active[Math.floor(active.length * share)] ?? 0);
const shade = (count: number) => (count ? 1 + quartiles.filter((quartile) => count > quartile).length : 0);

const COLORS = ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"];
const lead = new Date(Date.UTC(year, 0, 1)).getUTCDay();
const cells = days.map(({ date, count }, index) => {
  const slot = index + lead;
  return `  <rect x="${Math.floor(slot / 7) * 13}" y="${(slot % 7) * 13}" width="10" height="10" rx="2" fill="${COLORS[shade(count)]}"><title>${date}: ${count}</title></rect>`;
});

console.log(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 88">\n${cells.join("\n")}\n</svg>`);
