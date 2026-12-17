import { promises as fs } from "node:fs";
import path from "node:path";
import { type Repo, DEFAULT_REPO_MODEL } from "./repos";
import { defaultRepoColor, isRepoColor } from "./repo-color";

// Persistence for the repo list.
//
// stack.md fixes PostgreSQL as the project database. Until the DB is wired up
// (needs a running server + DATABASE_URL), the app persists to a local JSON
// file under .data/ so it runs and is manually acceptable with zero infra —
// which req-001 requires ("sofort gespeichert ... auch nach Neuladen"). The
// RepoStore interface is the seam: a Postgres-backed implementation drops in
// behind it without touching callers.

export interface RepoStore {
  list(): Promise<Repo[]>;
  /** Replace the whole ordered list (order = priority). */
  replace(repos: Repo[]): Promise<Repo[]>;
}

/**
 * Backfill for a persisted repo written before a field existed: `model`
 * (req-028), `monitored` (req-032), `weeklyBudget` (req-044) and
 * `selfAssign` (req-047) and `color` (req-078). Reading such a row as a Repo would silently
 * produce `undefined` rather than the documented default. Cheap and
 * idempotent — a repo that already has all four passes through unchanged.
 */
function withDefaults(repos: Repo[]): Repo[] {
  return repos.map((r) => ({
    ...r,
    model: r.model ?? DEFAULT_REPO_MODEL,
    monitored: r.monitored ?? false,
    weeklyBudget: r.weeklyBudget ?? null,
    selfAssign: r.selfAssign ?? false,
    // req-078: a repo without a stored tone gets the one derived from its name.
    color: isRepoColor(r.color) ? r.color : defaultRepoColor(r.name),
  }));
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "repos.json");

export function createFileStore(): RepoStore {
  return {
    async list() {
      try {
        const raw = await fs.readFile(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? withDefaults(parsed as Repo[]) : [];
      } catch {
        return [];
      }
    },
    async replace(repos) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(repos, null, 2), "utf8");
      return repos;
    },
  };
}

export function createMemoryStore(initial: Repo[] = []): RepoStore {
  let repos = withDefaults([...initial]);
  return {
    async list() {
      return [...repos];
    },
    async replace(next) {
      repos = [...next];
      return [...repos];
    },
  };
}

// Default store selection:
//  - DATABASE_URL set  -> PostgreSQL (production / deployed environments)
//  - otherwise         -> local JSON file (.data/) for zero-infra dev
// pg is imported lazily so tests and non-DB runs never load the driver.
function createDefaultStore(): RepoStore {
  if (process.env.DATABASE_URL || process.env.PGHOST) {
    const { createPgStore } =
      require("./pg-store") as typeof import("./pg-store");
    return createPgStore();
  }
  return createFileStore();
}

// The active store. Lazily built on first use; tests swap in a memory store.
let active: RepoStore | null = null;

export function getStore(): RepoStore {
  if (!active) active = createDefaultStore();
  return active;
}

export function setStore(store: RepoStore): void {
  active = store;
}
