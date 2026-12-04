// Das Kommando `systemblick` (req-055): Claude ruft es im Worker wie im Chat
// über sein Bash-Werkzeug auf, um nachzusehen, wie es dem laufenden System
// geht. Die ganze Logik steht in lib/system-look.ts; hier nur Ein- und Ausgabe.
//
// Im Worker-Abbild startet es über tsx, im App-Abbild als vorab gebündelte
// Datei (siehe Dockerfile.worker und Dockerfile) — beide unter demselben Namen.
//
// Exit 0 = Auskunft erteilt, 1 = Auskunft gescheitert, 2 = falscher Aufruf.

import { createInspectClient, runSystemLook, systemLookUrl } from "../lib/system-look";

async function main(): Promise<number> {
  const url = systemLookUrl();
  const result = await runSystemLook(process.argv.slice(2), {
    client: url ? createInspectClient(url) : null,
  });
  const stream = result.code === 0 ? process.stdout : process.stderr;
  stream.write(`${result.output}\n`);
  return result.code;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  },
);
