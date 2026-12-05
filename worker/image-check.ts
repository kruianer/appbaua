// Prüfung des Worker-Abbilds vor dem Ausrollen (req-054). Läuft IM neu
// gebauten Abbild, gestartet vom Deploy-Workflow:
//
//   docker compose run --rm -T worker npm run --silent image-check
//
// stdout: das Ergebnis als Markdown (für die Zusammenfassung des Laufs).
// stderr: je fehlendem Werkzeug eine Fehler-Anmerkung für GitHub Actions.
// Exit 0 = ausrollen, 1 = Werkzeug fehlt, 2 = Prüfung selbst gescheitert.
// Beides ungleich 0 hält das Ausrollen des Workers an.

import {
  checkImage,
  formatImageCheck,
  imageCheckAnnotations,
  imageCheckPasses,
  type RepoStack,
} from "../lib/image-check";
import { fetchRepoFile } from "../lib/health-md-source";
import { getStore } from "../lib/store";
import { STACK_FILE } from "../lib/test-gate";

async function main(): Promise<number> {
  // Nur die aktiven Repos: an den anderen arbeitet der Worker nicht.
  const repos = (await getStore().list()).filter((r) => r.active);
  const stacks: RepoStack[] = await Promise.all(
    repos.map(async (r) => {
      try {
        return { repo: r.name, stack: await fetchRepoFile(r, STACK_FILE) };
      } catch (err) {
        return { repo: r.name, error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
  const result = await checkImage(stacks);
  process.stdout.write(formatImageCheck(result));
  for (const line of imageCheckAnnotations(result)) process.stderr.write(`${line}\n`);
  return imageCheckPasses(result) ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stdout.write(
      `## Worker-Abbild NICHT ausgerollt — Prüfung gescheitert\n\n${String(err)}\n`,
    );
    process.stderr.write(
      `::error title=Worker-Abbild nicht geprüft::${String(err)} — der Worker wird nicht ausgerollt.\n`,
    );
    process.exit(2);
  },
);
