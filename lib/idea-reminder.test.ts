import { describe, it, expect } from "vitest";
import {
  REMINDER_LABEL,
  daysBetween,
  ideaReminder,
  parseIdea,
  reminderText,
  type OpenIdea,
} from "./idea-reminder";

const now = new Date(2026, 11, 4, 15, 0, 0);

/** An idea dated `daysAgo` calendar days before `now`. */
function idea(file: string, daysAgo: number, title = file): OpenIdea {
  return {
    file,
    title,
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo),
  };
}

describe("parseIdea (req-057)", () => {
  it("reads title and date from the idea's own frontmatter", () => {
    const i = parseIdea(
      "ideen-halde.md",
      ['---', 'titel: "Ideen-Halde — Vorschläge ohne Weg"', "datum: 2026-10-08", "---", "", "## Problem/Nutzen"].join("\n"),
    );
    expect(i.title).toBe("Ideen-Halde — Vorschläge ohne Weg");
    expect(i.date).toEqual(new Date(2026, 9, 8));
  });

  it("falls back to the file name when there is no title", () => {
    const i = parseIdea("csv-export.md", "---\ndatum: 2026-10-08\n---\n");
    expect(i.title).toBe("csv-export.md");
  });

  it("an idea without a date has none — the file date is never used", () => {
    expect(parseIdea("x.md", "# nur Text").date).toBeNull();
    expect(parseIdea("x.md", "---\ntitel: X\n---\n").date).toBeNull();
  });

  it("accepts date/title as English field names", () => {
    const i = parseIdea("x.md", "---\ntitle: X\ndate: 2026-01-02\n---\n");
    expect(i.title).toBe("X");
    expect(i.date).toEqual(new Date(2026, 0, 2));
  });
});

describe("daysBetween (req-057)", () => {
  it("counts calendar days, not hours", () => {
    expect(daysBetween(new Date(2026, 11, 3, 23, 59), new Date(2026, 11, 4, 0, 1))).toBe(1);
    expect(daysBetween(new Date(2026, 9, 8), new Date(2026, 11, 4))).toBe(57);
  });
});

describe("ideaReminder (req-057)", () => {
  it("AC: names the three oldest of the ideas older than 30 days", () => {
    const r = ideaReminder(
      [idea("a.md", 40), idea("b.md", 90), idea("c.md", 5), idea("d.md", 60), idea("e.md", 31)],
      now,
    );
    expect(r?.named.map((i) => i.file)).toEqual(["b.md", "d.md", "a.md"]);
  });

  it("AC: every named idea carries its age", () => {
    const r = ideaReminder([idea("a.md", 40), idea("b.md", 90)], now);
    expect(r?.named.map((i) => i.ageDays)).toEqual([90, 40]);
    const text = reminderText(r!);
    expect(text).toContain("90 Tage alt");
    expect(text).toContain("40 Tage alt");
  });

  it("AC: 12 due ideas -> three by name and the number 12", () => {
    const ideas = Array.from({ length: 12 }, (_, n) => idea(`idee-${n}.md`, 31 + n));
    ideas.push(idea("jung.md", 3));
    const r = ideaReminder(ideas, now)!;
    expect(r.named).toHaveLength(3);
    expect(r.total).toBe(12);
    const text = reminderText(r);
    expect(text).toContain("12 offene Ideen");
    expect(text).toContain("idee-11.md");
    expect(text).toContain("idee-10.md");
    expect(text).toContain("idee-9.md");
    expect(text).not.toContain("idee-8.md");
  });

  it("AC: all ideas younger than 30 days -> no reminder", () => {
    expect(ideaReminder([idea("a.md", 0), idea("b.md", 29), idea("c.md", 30)], now)).toBeNull();
    expect(ideaReminder([], now)).toBeNull();
  });

  it("an idea without a date is not reminded of", () => {
    expect(ideaReminder([{ file: "x.md", title: "x", date: null }], now)).toBeNull();
  });

  it("the text names the title and leads with the reminder label", () => {
    const text = reminderText(ideaReminder([idea("a.md", 45, "Dark Mode")], now)!);
    expect(text.startsWith(`${REMINDER_LABEL}:`)).toBe(true);
    expect(text).toContain("„Dark Mode“");
    expect(text).toContain("1 offene Idee liegt");
  });
});

describe("ideaReminder — named ideas rest for 30 days (req-057)", () => {
  const at = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 9).toISOString();

  it("AC: an idea named yesterday is not named again", () => {
    const r = ideaReminder([idea("a.md", 40), idea("b.md", 50)], now, { "b.md": at(1) });
    expect(r?.named.map((i) => i.file)).toEqual(["a.md"]);
    expect(r?.total).toBe(2);
  });

  it("AC: an idea named 31 days ago is named again", () => {
    const r = ideaReminder([idea("a.md", 80)], now, { "a.md": at(31) });
    expect(r?.named.map((i) => i.file)).toEqual(["a.md"]);
  });

  it("rests exactly 30 days: day 29 still quiet, day 30 back", () => {
    expect(ideaReminder([idea("a.md", 80)], now, { "a.md": at(29) })).toBeNull();
    expect(ideaReminder([idea("a.md", 80)], now, { "a.md": at(30) })).not.toBeNull();
  });

  it("a resting idea makes room for the next-oldest one", () => {
    const ideas = [idea("a.md", 90), idea("b.md", 80), idea("c.md", 70), idea("d.md", 60)];
    const r = ideaReminder(ideas, now, { "a.md": at(2) });
    expect(r?.named.map((i) => i.file)).toEqual(["b.md", "c.md", "d.md"]);
    expect(r?.total).toBe(4);
    expect(reminderText(r!)).toContain("darunter");
  });

  it("all due ideas resting -> no reminder", () => {
    expect(ideaReminder([idea("a.md", 90)], now, { "a.md": at(0) })).toBeNull();
  });

  it("an unreadable timestamp does not silence an idea", () => {
    expect(ideaReminder([idea("a.md", 90)], now, { "a.md": "kaputt" })).not.toBeNull();
  });
});
