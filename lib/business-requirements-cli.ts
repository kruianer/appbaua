import path from "node:path";
import { BR_FOLDERS } from "./business-requirements";
import {
  checkBusinessRequirementFiles,
  countByFolder,
  countByLayer,
  readBusinessRequirementFiles,
} from "./business-requirements-files";
import {
  applyBackfill,
  distributionLines,
  planBackfill,
  readLayeringFile,
} from "./business-requirements-layering";
import { applySplit, planSplitInRepo, splitSummary } from "./business-requirements-split";

// req-070: das Werkzeug der Skills für Business Requirements als eigene Dateien.
//
//   npm run br -- pruefen <repo-ordner>
//       prüft alle Dateien in den Postfächern gegen den Parser des Workers
//   npm run br -- aufteilen <repo-ordner> <dokument.md> [--schreiben]
//       teilt ein Sammeldokument einmalig in eine Datei je Anforderung auf;
//       ohne --schreiben zeigt es nur, was entstünde. Schreiben nur mit
//       --schichten <datei.json> (req-071): jede Datei bekommt eine Schicht.
//   npm run br -- nachtragen <repo-ordner> --schichten <datei.json> [--schreiben]
//       trägt Schicht und baut_auf in die vorhandenen Dateien ein, die noch
//       warten (nicht done/); der Text bleibt unverändert (req-071)
//
//   Schichten-Datei: { "KAR-07": { "schicht": "funktion", "baut_auf": ["KAR-01"] } }
//   --leere-schicht-ok: der Betreiber hat bestätigt, dass eine Schicht leer bleibt
//
// Aufruf im appbaua-Repo; <repo-ordner> ist die Arbeitskopie der App.

export async function runBusinessRequirementsCli(
  args: string[],
  print: (line: string) => void = console.log,
): Promise<number> {
  const [command, repo] = args;
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const write = args.includes("--schreiben");
  const leereSchichtOk = args.includes("--leere-schicht-ok");
  const layeringFile = option("--schichten");
  const layering = layeringFile ? await readLayeringFile(layeringFile) : null;

  if (command === "pruefen" && repo) {
    const files = await readBusinessRequirementFiles(path.resolve(repo));
    for (const [folder, n] of Object.entries(countByFolder(files))) print(`${folder}: ${n}`);
    // req-071: die Verteilung über das, was noch wartet (done/ bleibt, wie es ist)
    for (const line of distributionLines(countByLayer(files.filter((f) => f.folder !== BR_FOLDERS.done)))) {
      print(line);
    }
    const problems = checkBusinessRequirementFiles(files);
    for (const p of problems) print(`FEHLER ${p}`);
    print(problems.length === 0 ? `OK: ${files.length} Dateien` : `${problems.length} Fehler`);
    return problems.length === 0 ? 0 : 1;
  }
  if (command === "aufteilen" && repo && args[2] && !args[2].startsWith("--")) {
    if (layering && layering.problems.length > 0) {
      for (const p of layering.problems) print(`FEHLER ${p}`);
      return 1;
    }
    const plan = await planSplitInRepo(path.resolve(repo), args[2], {
      layering: layering?.map,
      leereSchichtOk,
    });
    for (const line of splitSummary(plan)) print(line);
    for (const p of plan.problems) print(`FEHLER ${p}`);
    if (plan.problems.length > 0) return 1;
    if (!write) {
      print("nur angesehen — zum Schreiben mit --schichten <datei.json> --schreiben aufrufen");
      return 0;
    }
    if (!plan.layered) {
      print("FEHLER ohne Schichten wird nicht aufgeteilt — jede Datei braucht eine Schicht: --schichten <datei.json>");
      return 1;
    }
    await applySplit(path.resolve(repo), plan);
    print(`geschrieben: ${plan.files.length} Dateien, ${args[2]} entfernt`);
    return 0;
  }
  if (command === "nachtragen" && repo) {
    if (!layering) {
      print("FEHLER nachtragen braucht --schichten <datei.json>");
      return 1;
    }
    for (const p of layering.problems) print(`FEHLER ${p}`);
    if (layering.problems.length > 0) return 1;
    const dir = path.resolve(repo);
    const plan = planBackfill(await readBusinessRequirementFiles(dir), layering.map, leereSchichtOk);
    print(`zu ändern: ${plan.changes.length} Dateien (nur das Frontmatter)`);
    for (const line of distributionLines(plan.counts)) print(line);
    for (const p of plan.problems) print(`FEHLER ${p}`);
    if (plan.problems.length > 0) return 1;
    if (!write) {
      print("nur angesehen — zum Schreiben mit --schreiben aufrufen");
      return 0;
    }
    await applyBackfill(dir, plan);
    print(`geschrieben: ${plan.changes.length} Dateien`);
    return 0;
  }
  print("Aufruf: npm run br -- pruefen <repo-ordner>");
  print("        npm run br -- aufteilen <repo-ordner> <dokument.md> [--schichten <datei.json> --schreiben]");
  print("        npm run br -- nachtragen <repo-ordner> --schichten <datei.json> [--schreiben]");
  return 2;
}

if (process.argv[1] && /business-requirements-cli\.ts$/.test(process.argv[1])) {
  runBusinessRequirementsCli(process.argv.slice(2)).then((code) => process.exit(code));
}
