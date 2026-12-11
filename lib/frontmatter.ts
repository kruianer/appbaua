// Ein Wert aus dem Frontmatter einer Markdown-Datei. Entstanden für die
// Business Requirements und mit ihnen zurückgebaut; geblieben, weil die
// Handbuchseiten unter guide/ ihren Status (draft | ready) genauso tragen
// und publish-guide ihn lesen muss.

/** Ein Wert aus dem Frontmatter einer .md, ohne Anführungszeichen — oder null. */
export function frontmatterValue(md: string, field: string): string | null {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (!kv || kv[1] !== field) continue;
    const raw = kv[2].trim();
    if (/^".*"$/.test(raw)) {
      try {
        return JSON.parse(raw);
      } catch {
        return raw.slice(1, -1);
      }
    }
    if (/^'.*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
    return raw || null;
  }
  return null;
}
