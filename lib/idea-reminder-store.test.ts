import { describe, it, expect } from "vitest";
import { createMemoryIdeaReminderStore, ideaMentionKey } from "./idea-reminder-store";

describe("idea reminder store (req-057)", () => {
  it("keys an idea by repo and file, so two repos never share a rest period", () => {
    expect(ideaMentionKey("appbaua", "x.md")).not.toBe(ideaMentionKey("andere", "x.md"));
  });

  it("memory store keeps what was set and hands out copies", async () => {
    const store = createMemoryIdeaReminderStore();
    expect(await store.get()).toEqual({});
    await store.set({ "appbaua::x.md": "2026-12-04T10:00:00.000Z" });
    const got = await store.get();
    got["appbaua::y.md"] = "später";
    expect(await store.get()).toEqual({ "appbaua::x.md": "2026-12-04T10:00:00.000Z" });
  });
});
