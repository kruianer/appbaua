---
type: code-review
repo: AppBaua
commit: b1bb796
date: 2026-12-22
---

# Code-Review: AppBaua (b1bb796)

Automatisch erstellt vom appbaua-Worker am 2026-12-22.

# Code-Review appbaua: Worker-Warteschlange, Nachweis-Voraussetzungen, Stand-Erkennung, Repo-Farben, App-Icon

**Stand:** `dev` @ `b1bb796`, 22.12.2026
**Umfang:** die Code-Änderungen seit der letzten Review (`1cee4cc`), 28 Commits: req-078 (Farbe je Repo), req-079 (Warteschlange nach Dringlichkeit), req-080 (Voraussetzungen des Nachweises), req-081 (Kennzahlen-Kacheln entfernt), bug-058, bug-059, bug-060 und das Icon für den Homebildschirm. Angesehen habe ich vor allem `lib/worker-loop.ts`, `lib/scheduling.ts`, `lib/preview.ts`, `lib/dev-proof.ts`, `lib/execute-step.ts`, `lib/page-step.ts`, `lib/page-proof.ts`, `lib/claude-runner.ts`, `lib/repo-color.ts` mit Store, Service und Route, sowie `middleware.ts`, `lib/app-icon.ts` und `app/layout.tsx`.

## Prüfläufe

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` | grün |
| `NODE_ENV=test npx vitest run` | grün: 141 Dateien, 2467 Tests bestanden, 9 übersprungen |
| `npm run lint` | keine Fehler, 5 Warnungen (die älteren `react-hooks/exhaustive-deps`) |

## Was gut ist

- **`planQueue` hat keine Seiteneffekte.** Die Funktion ist klein und gut getestet. Warteliste und Ausführung kommen jetzt aus derselben Funktion. Damit ist die alte Doppelplanung (`planPreview` neben `planRun`) wirklich weg, wie es req-079 verlangt.
- **Ausschlüsse je Durchgang:** `tried` mit `itemKey`/`typeKey` sorgt dafür, dass jeder Durchgang endet. Ein Paket, das in `ready/` liegen bleibt, kommt im selben Durchgang nicht wieder nach vorn.
- **Prüfung vor dem Nachweis (req-080):** `checkProofPrerequisites` ist sauber gekapselt und wird in `execute-step.ts` und `page-step.ts` gleich benutzt. Die drei Ausgänge „fehlt“, „unerreichbar“ und „bereit“ entsprechen genau CLAUDE.md.
- **Stand-Erkennung (bug-059):** `reportedCommit` nimmt unter `version`/`sha` nur Werte, die wie eine Commit-Kennung aussehen. Eine Versionsnummer wie `1.4.2` führt also nicht zu 45 Minuten Warten.
- **Repo-Farben:** Die Route nimmt nur Töne aus der Palette an (`isRepoColor`). Beide Stores belegen alte Zeilen mit einem Ton nach, der sich aus dem Namen ergibt. Ins `style` gelangen nur Werte aus `toneCss`, also kein Weg für eingeschleustes CSS.
- **Icons:** Nur `/icons/` ist öffentlich, sonst nichts. `/api/health` bleibt hinter der Anmeldung.

## Befunde

### 1. [wichtig] Ist `ready/` leer, laufen Aufräumen, nachgeholte Seiten-Auslieferung und Strandgut-Hinweis nicht mehr
`lib/scheduling.ts:162-170` (`planQueue`), `lib/preview.ts:86-100` (`readWaiting`), `lib/execute-step.ts:760-800`

Seit req-079 plant `planQueue` für einen Task-Typ mit Dateiwarteschlange nur dann eine Position, wenn in `ready/` mindestens eine `.md` liegt. `readWaiting` liest ausschließlich `readyDir(base)`. Liegt dort nichts, ruft die Schleife `runStep` für dieses Repo und diesen Typ gar nicht mehr auf.

Drei Teile hängen aber genau an diesem Aufruf und kommen vor oder anstelle von `oldestMd`:

- **`requeueStale` (Zeile 761):** Ein Lauf bricht ab (Absturz, Neustart des Containers), und seine `.md` bleibt in `in-progress/` liegen. Sie kommt erst wieder nach `ready/`, wenn in diesem Repo zufällig ein anderes Paket nach `ready/` gelegt wird.
- **`finishLeftoverPage` (Zeile 768):** Den Fall beschreibt der Kommentar selbst: „Abbruch zwischen Push und Deploy, oder das letzte offene Requirement liegt inzwischen in failed/“. Hier ist `ready/` typischerweise leer. Die Seite bleibt deshalb in `guide-pending.json`, und ihre Requirements mit `LAUFZEITVERHALTEN: ja` liegen weiter in `in-progress/`. So bleibt es, bis neue Arbeit in `ready/` kommt. Es gibt keinen Deploy und keinen Nachweis.
- **bug-044, `findStranded` (Zeile ~781):** Der Code läuft nur bei `!md`, also bei leerem `ready/`. Genau dann plant die Schleife keinen Schritt mehr. Der Hinweis, dass ein Paket auf `main` liegt, aber nie nach `dev` kam, ist damit praktisch tot.

Die Tests sind trotzdem grün. Die Tests zu `execute-step` rufen `runStep` direkt auf, und kein `worker-loop*.test.ts` deckt den Fall „`ready/` leer, aber `in-progress/` oder `guide-pending.json` nicht leer“ ab.

**Vorschlag:** `readWaiting` meldet für Typen mit Dateiwarteschlange zusätzlich „es gibt Liegengebliebenes“: eine `.md` in `in-progress/` oder, bei Requirements, ein Eintrag in `guide-pending.json`. `planQueue` setzt dafür eine Position mit `mdName: null` vor die wartenden Dateien. Für bug-044 genügt ein täglicher Schritt je Repo und Typ, auch bei leerem `ready/`. Das Muster von `ranToday` aus dem Verlauf passt dafür. Nach der Testpolicy des Repos gehört dazu zuerst ein Test in `worker-loop-queue.test.ts`, der heute rot ist.

### 2. [mittel] `commit` unter `/api/health` wird ohne Prüfung übernommen
`lib/dev-proof.ts:264-272` (`reportedCommit`), zusammen mit `STATE_PATHS` (bug-060)

Unter `version` und `sha` zählt nur ein Wert aus 7 bis 40 Hex-Zeichen, unter `commit` dagegen jeder nicht leere Text. Für `/api/version` war das in Ordnung, denn dort ist `commit` die vereinbarte Schnittstelle. Seit bug-060 wird aber auch `/api/health` fremder Apps gelesen. Dort ist `{"status":"ok","commit":"unknown"}` (oder `"dev"`, `"local"`) bei fehlender Build-Variable üblich.

**Szenario:** Die App meldet unter `/api/health` den Wert `commit: "unknown"`. `awaitDevCommit` hält das für einen fremden Stand und wartet 90 × 30 s = 45 Minuten. Danach ist das Ergebnis „alt“, und das Requirement oder die ganze Seite geht über `oldStateFailedText` nach `failed/`. Das ist genau das Verhalten, das bug-059 und bug-060 beheben wollten, nur aus der anderen Richtung.

**Vorschlag:** Dieselbe Hex-Prüfung auch auf `commit` anwenden, mindestens für Antworten von `/api/health`. Dazu ein Test mit `commit: "unknown"`, der „unbekannt“ erwartet.

### 3. [niedrig] Die Warteliste nennt eine Datei, die der Lauf womöglich nicht bearbeitet
`lib/worker-loop.ts:241`, `:473-478`, `runItem` → `deps.runStep(item.repo, item.taskType, recent)`

`QueueItem.mdName` wird nicht an `runStep` weitergegeben. `execute-step` wählt selbst (zuerst `finishLeftoverPage`, dann `oldestMd`). Meist ist es dieselbe Datei, weil beide nach dem Namen sortieren. Liefert der Schritt aber eine übrig gebliebene Seite aus, passiert Folgendes: Das Ergebnis ist „success“, `tried` vermerkt `itemKey` der angezeigten `.md`, und diese Datei wird im laufenden Durchgang nicht mehr eingeplant, obwohl sie unbearbeitet in `ready/` liegt. Das widerspricht leicht dem Abnahmekriterium von req-079: „die Liste zeigt NICHT eine andere Reihenfolge als die, in der gearbeitet wird“.

**Vorschlag:** `mdName` als Wunsch an `runStep` durchreichen, oder nach dem Lauf `decision.md` statt `item.mdName` in `tried` eintragen.

### 4. [niedrig] Farbe für ein unbekanntes Repo meldet trotzdem Erfolg
`lib/repo-service.ts:123-130`, `app/api/repos/[id]/color/route.ts`

`setRepoColor` mit einer unbekannten `id` schreibt die Liste unverändert zurück, und die Route antwortet mit 200. Andere Setter im Repo verhalten sich vermutlich gleich. Es schadet nichts, ist aber für die Oberfläche nicht unterscheidbar. Ein 404 wäre ehrlicher.

### 5. [offen aus der Review vom 15.12.] Die Befunde 1 bis 7 bestehen unverändert
- `markPageBuilt` läuft weiterhin in `deliverPage` vor `provePage` (`lib/page-step.ts:106`).
- `CODE_FILE` in `lib/test-gate.ts:145/170` filtert Nicht-Code-Dateien weiterhin still heraus.
- `finishLeftoverPage` blockiert bei `not-runnable` weiterhin.
- Der Schutz vor einem Deploy nach prod hängt weiter an `^(main|master)$` (`page-step.ts:168`).
- `SKIP_CI` in `page-deploy.ts:36` ist weiter unbenutzt.
- Der Kommentar in `.github/workflows/deploy.yml:12-15` ist veraltet.

Befund 1 der Vorwoche verschärft sich durch Befund 1 oben: Eine Seite, die in `guide-pending.json` hängt, wird jetzt zusätzlich nicht mehr nachgeholt.

## Hinweise zur Bauart (kein Fehler)

- **45 Minuten Warten blockieren einen Lauf-Platz.** `awaitDevCommit` hält bis zu 45 Minuten sowohl den Platz als auch das Repo belegt (bug-060). Bei `maxParallel = 1` wartet in dieser Zeit der ganze Worker, auch ein frisch gemeldeter Fehler in einem anderen Repo. Das läuft dem Ziel von req-079 („Dringendes zuerst“) zuwider. Das ist bewusst so entschieden, sollte dem Betreiber aber klar sein. Mittelfristig könnte der Nachweis wie bei req-075 als eigene, spätere Position in die Warteschlange gehen, statt im Lauf zu warten.
- **`force-dynamic` im Root-Layout** (`app/layout.tsx`) macht jede Seite dynamisch. Für diese App ist das unkritisch, weil fast alles ohnehin hinter der Anmeldung liegt. Die Begründung im Kommentar (ein Build für dev und prod, Icon je `APP_ORIGIN`) stimmt.

## Empfohlene Reihenfolge

1. **Befund 1:** Liegengebliebene Arbeit bleibt sonst unbemerkt liegen, und bug-044 ist wirkungslos.
2. **Befund 2:** Ein kleiner Eingriff, der einen Fehlschlag nach 45 Minuten Warten verhindert.
3. **Befund 1 der Vorwoche** (`markPageBuilt` erst nach dem Nachweis).
4. Den Rest bei Gelegenheit.

`systemblick` habe ich für diese Review nicht verwendet. Die Prüfläufe liefen ohne Zeitüberschreitungen, und der laufende Zustand des Systems spielte für die Prüfung des Codes keine Rolle.
