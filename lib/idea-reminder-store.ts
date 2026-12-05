// Persistence for "when was this idea last named" (req-057). Keyed by
// `${repoName}::${ideaFile}`, value = ISO timestamp of the reminder that named
// it. An idea named once rests for 30 days, which is far longer than the run
// log the worker hands a step — so this cannot be read off the Verlauf and has
// to survive a restart. Same store-seam pattern as the other lists:
// file-backed for zero-infra dev, Postgres when configured, memory for tests.
//
// Deliberately NOT in the target repo: the reminder must leave the repo
// exactly as it was (req-057).

import { promises as fs } from "node:fs";
import path from "node:path";

export type IdeaMentions = Record<string, string>;

export interface IdeaReminderStore {
  get(): Promise<IdeaMentions>;
  set(mentions: IdeaMentions): Promise<void>;
}

/** The store key of one idea of one repo. */
export function ideaMentionKey(repoName: string, file: string): string {
  return `${repoName}::${file}`;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "idea-mentions.json");

export function createFileIdeaReminderStore(): IdeaReminderStore {
  return {
    async get() {
      try {
        const parsed: unknown = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
        return parsed && typeof parsed === "object" ? (parsed as IdeaMentions) : {};
      } catch {
        return {};
      }
    },
    async set(mentions) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(mentions, null, 2), "utf8");
    },
  };
}

export function createMemoryIdeaReminderStore(
  initial: IdeaMentions = {},
): IdeaReminderStore {
  let mentions = { ...initial };
  return {
    async get() {
      return { ...mentions };
    },
    async set(next) {
      mentions = { ...next };
    },
  };
}

function createDefaultIdeaReminderStore(): IdeaReminderStore {
  if (process.env.DATABASE_URL || process.env.PGHOST) {
    const { createPgIdeaReminderStore } =
      require("./pg-store") as typeof import("./pg-store");
    return createPgIdeaReminderStore();
  }
  return createFileIdeaReminderStore();
}

let active: IdeaReminderStore | null = null;

export function getIdeaReminderStore(): IdeaReminderStore {
  if (!active) active = createDefaultIdeaReminderStore();
  return active;
}

export function setIdeaReminderStore(store: IdeaReminderStore): void {
  active = store;
}
