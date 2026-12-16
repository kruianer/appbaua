// req-078: every repo has a colour of its own, so the operator recognises a
// repo in the Aktivität and the Verlauf at a glance instead of reading names.
// Pure data + helpers, no I/O — shared by server, components and tests.

/**
 * The twelve tones a repo can carry. All of them sit on the SAME saturation
 * and lightness and differ only in hue, so no repo looks louder than another.
 * The colour assigns, it does not judge: whether a run succeeded or failed is
 * said by the status badge alone — that is also why no tone is a plain red.
 */
const SATURATION = 55;
const LIGHTNESS = 68;

const TONES = [
  { id: "koralle", label: "Koralle", hue: 12 },
  { id: "apricot", label: "Apricot", hue: 32 },
  { id: "bernstein", label: "Bernstein", hue: 48 },
  { id: "limette", label: "Limette", hue: 78 },
  { id: "gruen", label: "Grün", hue: 130 },
  { id: "mint", label: "Mint", hue: 158 },
  { id: "tuerkis", label: "Türkis", hue: 185 },
  { id: "himmel", label: "Himmel", hue: 205 },
  { id: "blau", label: "Blau", hue: 225 },
  { id: "lavendel", label: "Lavendel", hue: 250 },
  { id: "violett", label: "Violett", hue: 280 },
  { id: "rosa", label: "Rosa", hue: 325 },
] as const;

export type RepoColor = (typeof TONES)[number]["id"];

export type RepoTone = {
  id: RepoColor;
  label: string;
  /** CSS colour value, ready for `background`/`border`. */
  css: string;
};

export const REPO_TONES: readonly RepoTone[] = TONES.map((t) => ({
  id: t.id,
  label: t.label,
  css: `hsl(${t.hue} ${SATURATION}% ${LIGHTNESS}%)`,
}));

export const REPO_COLORS: readonly RepoColor[] = REPO_TONES.map((t) => t.id);

export function isRepoColor(value: unknown): value is RepoColor {
  return typeof value === "string" && (REPO_COLORS as readonly string[]).includes(value);
}

/**
 * The tone a repo starts with, derived from its name (FNV-1a), so a repo has a
 * colour from the very first moment — before anyone picked one — and the same
 * name always lands on the same tone.
 */
export function defaultRepoColor(name: string): RepoColor {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return REPO_COLORS[h % REPO_COLORS.length];
}

/** The CSS value of a tone id. */
export function toneCss(color: RepoColor): string {
  return (REPO_TONES.find((t) => t.id === color) ?? REPO_TONES[0]).css;
}

/** Repo name → tone, as the Aktivität and the Verlauf look it up. */
export type RepoColorMap = Record<string, RepoColor>;

export function repoColorMap(
  repos: readonly { name: string; color?: RepoColor | null }[],
): RepoColorMap {
  const map: RepoColorMap = {};
  for (const r of repos) map[r.name] = r.color ?? defaultRepoColor(r.name);
  return map;
}

/**
 * The CSS colour of a repo by name. A name the map does not know (a repo that
 * has since been removed, or a view rendered without the list) still gets its
 * name-derived tone — never no colour at all.
 */
export function repoColorCss(name: string, map?: RepoColorMap): string {
  const stored = map?.[name];
  return toneCss(isRepoColor(stored) ? stored : defaultRepoColor(name));
}
