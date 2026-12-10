import path from "node:path";
import {
  checkBusinessRequirementFiles,
  countByFolder,
  readBusinessRequirementFiles,
} from "./business-requirements-files";

// req-070: das Werkzeug der Skills für Business Requirements als eigene Dateien.
//
//   npm run br -- pruefen <repo-ordner>
//       prüft alle Dateien in den Postfächern gegen den Parser des Workers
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
  print("Aufruf: npm run br -- pruefen <repo-ordner>");
  return 2;
}

if (process.argv[1] && /business-requirements-cli\.ts$/.test(process.argv[1])) {
  runBusinessRequirementsCli(process.argv.slice(2)).then((code) => process.exit(code));
}
