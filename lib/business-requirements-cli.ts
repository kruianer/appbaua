import path from "node:path";
import {
  checkBusinessRequirementFiles,
  countByFolder,
  readBusinessRequirementFiles,
} from "./business-requirements-files";
import { applySplit, planSplitInRepo, splitSummary } from "./business-requirements-split";

// req-070: das Werkzeug der Skills für Business Requirements als eigene Dateien.
//
//   npm run br -- pruefen <repo-ordner>
//       prüft alle Dateien in den Postfächern gegen den Parser des Workers
//   npm run br -- aufteilen <repo-ordner> <dokument.md> [--schreiben]
//       teilt ein Sammeldokument einmalig in eine Datei je Anforderung auf;
//       ohne --schreiben zeigt es nur, was entstünde
//
// Aufruf im appbaua-Repo; <repo-ordner> ist die Arbeitskopie der App.

export async function runBusinessRequirementsCli(
  args: string[],
  print: (line: string) => void = console.log,
): Promise<number> {
  const [command, repo] = args;
  if (command === "pruefen" && repo) {
    const files = await readBusinessRequirementFiles(path.resolve(repo));
    for (const [folder, n] of Object.entries(countByFolder(files))) print(`${folder}: ${n}`);
    const problems = checkBusinessRequirementFiles(files);
    for (const p of problems) print(`FEHLER ${p}`);
    print(problems.length === 0 ? `OK: ${files.length} Dateien` : `${problems.length} Fehler`);
    return problems.length === 0 ? 0 : 1;
  }
  if (command === "aufteilen" && repo && args[2]) {
    const plan = await planSplitInRepo(path.resolve(repo), args[2]);
    for (const line of splitSummary(plan)) print(line);
    for (const p of plan.problems) print(`FEHLER ${p}`);
    if (plan.problems.length > 0) return 1;
    if (!args.includes("--schreiben")) {
      print("nur angesehen — zum Schreiben mit --schreiben aufrufen");
      return 0;
    }
    await applySplit(path.resolve(repo), plan);
    print(`geschrieben: ${plan.files.length} Dateien, ${args[2]} entfernt`);
    return 0;
  }
  print("Aufruf: npm run br -- pruefen <repo-ordner>");
  print("        npm run br -- aufteilen <repo-ordner> <dokument.md> [--schreiben]");
  return 2;
}

if (process.argv[1] && /business-requirements-cli\.ts$/.test(process.argv[1])) {
  runBusinessRequirementsCli(process.argv.slice(2)).then((code) => process.exit(code));
}
