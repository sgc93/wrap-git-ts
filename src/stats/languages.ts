import type { Language } from "../types.ts";

export interface LanguageSource {
  /** How much this repository counts for, such as its commits in a period. */
  weight: number;
  languages: { name: string; color: string | null; size: number }[];
}

/** Split each source's weight across its languages by size, then total them. */
export const languageShares = (sources: LanguageSource[]): Language[] => {
  const totals = new Map<string, { color: string; weight: number; repositories: number }>();
  let sum = 0;

  for (const { weight, languages } of sources) {
    const bytes = languages.reduce((n, l) => n + l.size, 0);
    if (!bytes || !weight) continue;
    sum += weight;
    for (const { name, color, size } of languages) {
      const entry = totals.get(name) ?? { color: color ?? "#8b8b8b", weight: 0, repositories: 0 };
      entry.weight += (weight * size) / bytes;
      entry.repositories++;
      totals.set(name, entry);
    }
  }

  return [...totals]
    .map(([name, t]) => ({
      name,
      color: t.color,
      share: Math.round((1000 * t.weight) / sum) / 10,
      repositories: t.repositories
    }))
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));
};
