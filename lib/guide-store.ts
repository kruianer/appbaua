// Was der Worker sich je Handbuchseite merkt (req-077): aus welchem Stand er
// sie zuletzt gebaut hat und welchen Stand er zuletzt abschließend behandelt
// hat. Schlüssel `${repoName}::${kapitel}` (guideKey), je Repo getrennt.
//
// Bewusst NICHT im Ziel-Repo: guide/ gehört dem Betreiber, der Worker schreibt
// nie hinein (CLAUDE.md, guide/README.md). Muss einen Neustart überstehen —
// dateibasiert ohne Datenbank, Postgres wenn konfiguriert, Speicher für Tests.

import { promises as fs } from "node:fs";
import path from "node:path";

import type { GuideRecords } from "./guide";

export type { GuideRecords };

export interface GuideStore {
  get(): Promise<GuideRecords>;
  set(records: GuideRecords): Promise<void>;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "guide-builds.json");

export function createFileGuideStore(): GuideStore {
  return {
    async get() {
      try {
        const parsed: unknown = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
        return parsed && typeof parsed === "object" ? (parsed as GuideRecords) : {};
      } catch {
        return {};
      }
    },
    async set(records) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(records, null, 2), "utf8");
    },
  };
}

export function createMemoryGuideStore(
  initial: GuideRecords = {},
): GuideStore {
  let records = { ...initial };
  return {
    async get() {
      return { ...records };
    },
    async set(next) {
      records = { ...next };
    },
  };
}

function createDefaultGuideStore(): GuideStore {
  if (process.env.DATABASE_URL || process.env.PGHOST) {
    const { createPgGuideStore } =
      require("./pg-store") as typeof import("./pg-store");
    return createPgGuideStore();
  }
  return createFileGuideStore();
}

let active: GuideStore | null = null;

export function getGuideStore(): GuideStore {
  if (!active) active = createDefaultGuideStore();
  return active;
}

export function setGuideStore(store: GuideStore): void {
  active = store;
}
