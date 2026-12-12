import { describe, it, expect } from "vitest";
import {
  DEFAULT_TASK_TYPES,
  GUIDE_TASK_ID,
  STARTS_INACTIVE,
  defaultTaskTypes,
  isOvernightWindow,
  isValidTime,
  isValidWindow,
  isWithinWindow,
  prefillDay,
  runsAlways,
  toMinutes,
  withMissingDefaults,
} from "./task-types";

describe("defaultTaskTypes", () => {
  it("are the vision types in order P1–P5, Security next to Code-Review", () => {
    expect(defaultTaskTypes().map((t) => t.label)).toEqual([
      "Bugs",
      "Requirements",
      "Feedback",
      "Code-Review",
      "Security",
      "Doku",
      "Ideen",
      "Freigegebene Ideen",
      "Handbuch",
      "Selbstauftrag",
    ]);
  });
  it("all start always-on with an empty schedule, and active — except the ones in STARTS_INACTIVE", () => {
    for (const t of defaultTaskTypes()) {
      expect(t.active).toBe(!STARTS_INACTIVE.has(t.id));
      expect(t.always).toBe(true);
      expect(Object.values(t.schedule).every((d) => !d.enabled)).toBe(true);
    }
  });
  // req-077 AC14: "Handbuch" schreibt Requirements direkt nach ready/ — er
  // kommt ausgeschaltet an, in einer frischen wie in einer bestehenden Liste.
  it("Handbuch erscheint ausgeschaltet — frisch und als Nachtrag in einer bestehenden Liste", () => {
    expect(defaultTaskTypes().find((t) => t.id === GUIDE_TASK_ID)!.active).toBe(false);
    const stored = defaultTaskTypes().filter((t) => t.id !== GUIDE_TASK_ID);
    const next = withMissingDefaults(stored);
    const guide = next.find((t) => t.id === GUIDE_TASK_ID)!;
    expect(guide.label).toBe("Handbuch");
    expect(guide.active).toBe(false);
    // die anderen bleiben, wie sie waren
    expect(next.filter((t) => t.id !== GUIDE_TASK_ID).every((t) => t.active)).toBe(true);
  });
  it("has exactly ten predefined types", () => {
    expect(DEFAULT_TASK_TYPES).toHaveLength(10);
  });
});

// req-014: Security was added after the stores had already been seeded, so a
// list that lacks a predefined type has to grow it back — without touching the
// user's order, activation or schedules.
describe("withMissingDefaults", () => {
  const stored = () =>
    defaultTaskTypes().filter((t) => t.id !== "security");

  it("adds a missing predefined type", () => {
    expect(withMissingDefaults(stored()).map((t) => t.id)).toContain("security");
  });

  it("puts it at its place in the default order (after Code-Review)", () => {
    const ids = withMissingDefaults(stored()).map((t) => t.id);
    expect(ids).toEqual([
      "bug",
      "requirement",
      "feedback",
      "code-review",
      "security",
      "doku",
      "ideen",
      "idee-freigabe",
      "handbuch",
      "selbstauftrag",
    ]);
  });

  it("keeps the user's own order, activation and schedule", () => {
    const custom = stored().map((t) =>
      t.id === "doku" ? { ...t, active: false, always: false } : t,
    );
    // the user dragged Ideen to the top
    const next = withMissingDefaults([
      custom.find((t) => t.id === "ideen")!,
      ...custom.filter((t) => t.id !== "ideen"),
    ]);
    // Ideen stays where the user dragged it; the new type follows Code-Review.
    expect(next.map((t) => t.id)).toEqual([
      "ideen",
      "bug",
      "requirement",
      "feedback",
      "code-review",
      "security",
      "doku",
      "idee-freigabe",
      "handbuch",
      "selbstauftrag",
    ]);
    expect(next.find((t) => t.id === "doku")!.active).toBe(false);
    expect(next.find((t) => t.id === "doku")!.always).toBe(false);
  });

  it("a missing type without a predecessor lands before its successor, not last", () => {
    const only = defaultTaskTypes().filter((t) => t.id === "ideen");
    // Bugs are P1: re-adding them at the end would silently demote them.
    expect(withMissingDefaults(only).map((t) => t.id)).toEqual([
      "bug",
      "requirement",
      "feedback",
      "code-review",
      "security",
      "doku",
      "ideen",
      "idee-freigabe",
      "handbuch",
      "selbstauftrag",
    ]);
  });

  it("returns the same list unchanged when nothing is missing", () => {
    const all = defaultTaskTypes();
    expect(withMissingDefaults(all)).toBe(all);
  });

  // Der Rückbau des Business-Requirements-Wegs nimmt die Typen aus den
  // Vorgaben — in einer Liste, die schon gespeichert war, liegen sie aber
  // weiter. sourceFor fällt für sie auf "recurring" zurück, sie würden also
  // als gewöhnlicher wiederkehrender Task laufen und Code anfassen.
  it.each([["business-requirements"], ["abhaengigkeiten"], ["planer"]])(
    "entfernt den zurückgebauten Typ %s aus einer gespeicherten Liste",
    (id) => {
      const withRetired = [
        ...defaultTaskTypes(),
        { ...defaultTaskTypes()[0], id, label: id, active: true },
      ];
      const out = withMissingDefaults(withRetired);
      expect(out.map((t) => t.id)).not.toContain(id);
      expect(out).toHaveLength(defaultTaskTypes().length);
    },
  );

  it("lässt einen selbst angelegten Typ stehen", () => {
    const own = { ...defaultTaskTypes()[0], id: "mein-task", label: "Mein Task" };
    const out = withMissingDefaults([...defaultTaskTypes(), own]);
    expect(out.map((t) => t.id)).toContain("mein-task");
  });

  it("entfernt mehrere zurückgebaute Typen auf einmal", () => {
    const base = defaultTaskTypes();
    const out = withMissingDefaults([
      ...base,
      { ...base[0], id: "business-requirements", label: "Business Requirements" },
      { ...base[0], id: "abhaengigkeiten", label: "Abhängigkeiten" },
      { ...base[0], id: "planer", label: "Planer" },
    ]);
    expect(out.map((t) => t.id)).toEqual(base.map((t) => t.id));
  });
});

describe("isValidTime", () => {
  it("accepts HH:MM in 24h", () => {
    expect(isValidTime("17:00")).toBe(true);
    expect(isValidTime("00:00")).toBe(true);
    expect(isValidTime("23:59")).toBe(true);
  });
  it("rejects malformed or out-of-range", () => {
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("9:5")).toBe(false);
    expect(isValidTime("abc")).toBe(false);
  });
});

describe("toMinutes", () => {
  it("converts HH:MM to minutes", () => {
    expect(toMinutes("01:30")).toBe(90);
  });
  it("is null for invalid input", () => {
    expect(toMinutes(null)).toBeNull();
    expect(toMinutes("bad")).toBeNull();
  });
});

describe("isValidWindow", () => {
  it("both empty = all day = valid", () => {
    expect(isValidWindow(null, null)).toBe(true);
  });
  it("end after start = valid", () => {
    expect(isValidWindow("17:00", "19:00")).toBe(true);
  });
  // bug-004: end before start is a window over midnight, not an error.
  it("end before start = window over midnight = valid", () => {
    expect(isValidWindow("22:00", "06:00")).toBe(true);
    expect(isValidWindow("19:00", "17:00")).toBe(true);
    expect(isValidWindow("23:59", "00:00")).toBe(true);
  });
  it("equal start/end = invalid", () => {
    expect(isValidWindow("10:00", "10:00")).toBe(false);
  });
  it("only one side filled = invalid", () => {
    expect(isValidWindow("09:00", null)).toBe(false);
    expect(isValidWindow(null, "09:00")).toBe(false);
  });
  it("malformed times = invalid", () => {
    expect(isValidWindow("22:00", "6:0")).toBe(false);
    expect(isValidWindow("24:00", "06:00")).toBe(false);
  });
});

describe("isOvernightWindow", () => {
  it("is true only when the end lies before the start", () => {
    expect(isOvernightWindow(22 * 60, 6 * 60)).toBe(true);
    expect(isOvernightWindow(9 * 60, 17 * 60)).toBe(false);
    expect(isOvernightWindow(10 * 60, 10 * 60)).toBe(false);
  });
});

describe("isWithinWindow", () => {
  const start = 22 * 60; // 22:00
  const end = 6 * 60; // 06:00

  it("same-day window includes both ends and excludes the outside", () => {
    expect(isWithinWindow(9 * 60, 9 * 60, 17 * 60)).toBe(true); // 09:00
    expect(isWithinWindow(17 * 60, 9 * 60, 17 * 60)).toBe(true); // 17:00
    expect(isWithinWindow(8 * 60 + 59, 9 * 60, 17 * 60)).toBe(false);
    expect(isWithinWindow(17 * 60 + 1, 9 * 60, 17 * 60)).toBe(false);
  });

  it("window over midnight covers the late evening", () => {
    expect(isWithinWindow(22 * 60, start, end)).toBe(true); // 22:00
    expect(isWithinWindow(23 * 60 + 30, start, end)).toBe(true); // 23:30
    expect(isWithinWindow(23 * 60 + 59, start, end)).toBe(true); // 23:59
  });

  it("window over midnight covers the early morning", () => {
    expect(isWithinWindow(0, start, end)).toBe(true); // 00:00
    expect(isWithinWindow(2 * 60, start, end)).toBe(true); // 02:00
    expect(isWithinWindow(6 * 60, start, end)).toBe(true); // 06:00
  });

  it("window over midnight excludes the day in between", () => {
    expect(isWithinWindow(6 * 60 + 1, start, end)).toBe(false); // 06:01
    expect(isWithinWindow(12 * 60, start, end)).toBe(false); // 12:00
    expect(isWithinWindow(21 * 60 + 59, start, end)).toBe(false); // 21:59
  });
});

describe("runsAlways", () => {
  it("active type with the always flag runs always", () => {
    const [t] = defaultTaskTypes();
    expect(t.always).toBe(true);
    expect(runsAlways(t)).toBe(true);
  });
  it("always off = does not run always", () => {
    const t = { ...defaultTaskTypes()[0], always: false };
    expect(runsAlways(t)).toBe(false);
  });
  it("inactive type does not 'run always' even with always on", () => {
    const t = { ...defaultTaskTypes()[0], active: false, always: true };
    expect(runsAlways(t)).toBe(false);
  });
});

describe("prefillDay", () => {
  it("fills empty sides on an enabled day (00:00 / 23:59)", () => {
    expect(prefillDay({ enabled: true, start: null, end: null })).toEqual({
      enabled: true,
      start: "00:00",
      end: "23:59",
    });
  });
  it("fills only the empty side", () => {
    expect(prefillDay({ enabled: true, start: "09:00", end: null })).toEqual({
      enabled: true,
      start: "09:00",
      end: "23:59",
    });
  });
  it("leaves a disabled day untouched", () => {
    const d = { enabled: false, start: null, end: null };
    expect(prefillDay(d)).toEqual(d);
  });
});
