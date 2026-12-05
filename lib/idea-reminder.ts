// req-057: the worker reminds of ideas that have been lying around. A new idea
// shows up once in the Verlauf and then vanishes into history; so whenever the
// Ideen task proposes a new one, the same Verlauf entry also names the repo's
// open ideas older than REMINDER_AGE_DAYS — the three oldest by name and age,
// plus how many are due in total.
//
// The worker only reminds. It never moves, changes or deletes an idea; the
// decision stays with the operator in the repo.
//
// An idea's age comes from the `datum:` in its own frontmatter, never from the
// file's mtime: cloning a repo gives every file a fresh date.

/** From how many days on an open idea counts as lying around. */
export const REMINDER_AGE_DAYS = 30;

/** How many of the due ideas the Verlauf names. */
export const REMINDER_NAMED = 3;

/** What leads the reminder in the Verlauf entry. */
export const REMINDER_LABEL = "Erinnerung";

export type OpenIdea = {
  /** File name inside the idea folder — the stable key of an idea. */
  file: string;
  /** Frontmatter `titel:`, or the file name when the idea has none. */
  title: string;
  /** Frontmatter `datum:`; null when the idea carries no readable date. */
  date: Date | null;
};

export type NamedIdea = { file: string; title: string; ageDays: number };

export type Reminder = { named: NamedIdea[]; total: number };

/** The frontmatter block of a markdown file, or "" when it has none. */
function frontmatter(content: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  return m ? m[1] : "";
}

function field(content: string, name: string): string | null {
  const re = new RegExp(`^${name}:\\s*(.*?)\\s*$`, "m");
  const m = re.exec(frontmatter(content));
  if (!m) return null;
  const value = m[1].replace(/^["']|["']$/g, "").trim();
  return value || null;
}

/**
 * The idea as the reminder sees it, read off its own content. `datum:` is
 * what the Ideen prompt asks for; `date:` is accepted as well, since ideas
 * filed by hand do not always follow the German field names.
 */
export function parseIdea(file: string, content: string): OpenIdea {
  const raw = field(content, "datum") ?? field(content, "date");
  const m = raw ? /^(\d{4})-(\d{2})-(\d{2})/.exec(raw) : null;
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  return {
    file,
    title: field(content, "titel") ?? field(content, "title") ?? file,
    date,
  };
}

/** Whole calendar days from `from` to `to`, by local date — not by hours. */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86_400_000);
}

/**
 * When each idea of a repo was last named in a reminder: file name -> ISO
 * timestamp. Kept by the worker (see idea-reminder-store.ts), never in the
 * repo — reminding must not touch the repo.
 */
export type LastMentioned = Record<string, string>;

/** Was this idea named within the last REMINDER_AGE_DAYS days? */
function recentlyMentioned(iso: string | undefined, now: Date): boolean {
  if (!iso) return false;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return false;
  return daysBetween(at, now) < REMINDER_AGE_DAYS;
}

/**
 * Which ideas to remind of, or null when there is nothing to say. Due is every
 * open idea older than REMINDER_AGE_DAYS, and `total` counts all of them. Of
 * those, an idea named within the last REMINDER_AGE_DAYS days rests; the
 * oldest REMINDER_NAMED of the rest are named. With nothing left to name there
 * is no reminder — a bare number would only repeat yesterday's entry.
 */
export function ideaReminder(
  ideas: OpenIdea[],
  now: Date,
  lastMentioned: LastMentioned = {},
): Reminder | null {
  const due = ideas
    .filter((i): i is OpenIdea & { date: Date } => i.date !== null)
    .map((i) => ({ file: i.file, title: i.title, ageDays: daysBetween(i.date, now) }))
    .filter((i) => i.ageDays > REMINDER_AGE_DAYS)
    .sort((a, b) => b.ageDays - a.ageDays || a.file.localeCompare(b.file));
  const named = due
    .filter((i) => !recentlyMentioned(lastMentioned[i.file], now))
    .slice(0, REMINDER_NAMED);
  if (named.length === 0) return null;
  return { named, total: due.length };
}

/** The reminder as it reads in the Verlauf entry. */
export function reminderText(r: Reminder): string {
  const count =
    r.total === 1
      ? `1 offene Idee liegt länger als ${REMINDER_AGE_DAYS} Tage`
      : `${r.total} offene Ideen liegen länger als ${REMINDER_AGE_DAYS} Tage`;
  const names = r.named
    .map((i) => `„${i.title}“ (${i.file}, ${i.ageDays} Tage alt)`)
    .join(", ");
  const lead = r.named.length < r.total ? "darunter" : "nämlich";
  return `${REMINDER_LABEL}: ${count} — ${lead}: ${names}`;
}
