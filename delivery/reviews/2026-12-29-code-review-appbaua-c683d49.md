---
type: code-review
repo: AppBaua
commit: c683d49
date: 2026-12-29
---

# Code-Review: AppBaua (c683d49)

Automatisch erstellt vom appbaua-Worker am 2026-12-29.

# Code-Review appbaua: Fehler sperrt nur sein Paket, devops.md vom Server, uv im Abbild, Datenbankzugang der Läufe

**Stand:** `dev` @ `c683d49`, 29.12.2026
**Umfang:** die Code-Änderungen seit der letzten Review (`b1bb796`): bug-061, bug-062, bug-063 und bug-064. Betroffen sind `lib/execute-step.ts`, `lib/worker-loop.ts`, `lib/workspace.ts` und `Dockerfile.worker`. Dazu habe ich die angrenzenden Wege gelesen (`lib/page-step.ts`, `lib/preview.ts`, `lib/scheduling.ts`, `lib/dev-proof.ts`, `lib/health-md-source.ts`) und die offenen Befunde der Vorwochen nachgeprüft.

## Kurzfassung

Alle vier Bugfixes beheben den gemeldeten Fall. Zwei haben Lücken:

- **bug-062:** Wird in einem Repo der Branch `dev` gelöscht und auf `main` umgestellt, arbeitet der Worker weiter auf `dev`. Das habe ich nachgestellt.
- **bug-061:** Auch Fehler, die das ganze Repo betreffen, gelten jetzt als Problem eines einzelnen Pakets.

Der wichtigste Altbefund (Warteschlange übersieht Liegengebliebenes) ist weiter offen.

## Prüfläufe

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` | grün |
| `NODE_ENV=test npm test` | grün: 142 Dateien, 2475 Tests bestanden, 9 übersprungen (Wächter-Tests) |
| `npm run lint` | keine Fehler, 5 Warnungen (die bekannten `react-hooks/exhaustive-deps` in `components/TaskControl.tsx`) |

## Was gut ist

- **bug-064 sitzt an der richtigen Stelle.** `run()` ist der einzige `spawn`-Aufruf in `lib/`, `agent/`, `worker/`, `scripts/` und `app/`. Der Test misst einen echten Prozess statt eines Mocks. In diesem Lauf selbst sind keine `PG*`-Variablen gesetzt.
- **bug-061 unterscheidet sauber**, ob die `.md` wirklich verschoben wurde oder das Verschieben scheiterte. Der Fall ist auch in der Schleife getestet.
- **bug-062 schont den Chat:** Mit `keepLocalWork` zählen weiter die lokalen Änderungen des Betreibers.

## Neue Befunde

### 1. [mittel] Nach dem Wechsel von `dev` auf `main` bleibt der Worker auf dem gelöschten `dev`
`lib/workspace.ts`: `readDevops`, `syncRepo`, `prepareRepoOnConvention`

`syncRepo` holt mit `git fetch origin` ohne `--prune`. Löscht der Betreiber `dev` auf dem Server, bleibt `origin/dev` in der Arbeitskopie stehen. `@{upstream}` zeigt dann auf diesen alten Stand, und `readDevops` liest daraus die alte devops.md.

**Nachgestellt** mit echtem git in einem Wegwerf-Repo:
1. Die devops.md nennt `dev`, der Worker bereitet das Repo vor.
2. Auf `main` wird die devops.md auf `main` geändert, `dev` wird auf dem Server gelöscht.
3. `prepareRepoOnConvention` liefert weiter `dev`.

**Folge:**
- Neue Requirements auf `main` sieht der Worker nicht.
- Weil die alte devops.md `dev` ausdrücklich nennt, gilt der Branch als gewünscht. Laut Code legt der nächste Push ihn auf dem Server wieder an.
- Der Verlauf meldet nichts davon.

**Vorschlag:** `fetch --prune` allein reicht nicht, denn ohne Upstream fällt `readDevops` auf die ebenso alte Arbeitskopie zurück. Fehlt der ausgecheckte Branch auf dem Server, sollte die devops.md vom Default-Branch gelesen werden. Dazu gehört zuerst ein roter Test mit genau diesem Ablauf.

### 2. [mittel] `parkedOnly` hält auch repo-weite Fehler für Einzelfälle
`lib/execute-step.ts`: `parkedOnly`, `parkFailed`; `lib/worker-loop.ts`: `runItem`

Die Erkennung hängt allein am Text „nach failed/ verschoben (“. Zwei Fälle passen nicht dazu:

- **Der Push des Verschiebens scheitert.** `commitAndPush` wirft dann nicht, sondern liefert `push failed: …`. `parkFailed` hängt trotzdem „nach failed/ verschoben (push failed: …)“ an, und `parkedOnly` ergibt `true` (nachgeprüft). Der Kommentar über der Funktion sagt das Gegenteil: Ein gescheiterter Push betreffe das ganze Repo. Der Worker startet dann das nächste Paket, obwohl er dessen Ergebnis womöglich auch nicht pushen kann.
- **Die Ursache liegt an dev oder an der Suite.** Antwortet dev nicht, liefert es den alten Stand aus oder ist die Suite unabhängig vom Paket rot, landet jedes weitere Requirement im selben Durchgang in `failed/`. Jedes kostet einen vollen Lauf und bei altem Stand bis zu 45 Minuten Warten. Vor bug-061 endete das nach einem Paket je Durchgang.

**Vorschlag:** `StepDecision` bekommt ein eigenes Feld, etwa `scope: "package" | "repo"`. `parkFailed` setzt es nach dem tatsächlichen Push-Ergebnis. „dev unerreichbar“ und „alter Stand“ gelten als `repo`.

### 3. [niedrig] bug-061 gilt nicht für Handbuchseiten
`lib/page-step.ts`: `provePage`, `finishLeftoverPage`

Scheitert der Nachweis einer Seite, gehen die betroffenen Requirements nach `failed/`. Die Meldung lautet dort aber „req-201 nach failed/“, ohne Dateiname und ohne den gesuchten Text. `parkedOnly` ergibt `false`, und das Repo × Requirements bleibt für den ganzen Durchgang gesperrt. Das ist genau der Zustand, den das erste Abnahmekriterium von bug-061 ausschließt. Das Feld aus Befund 2 löst das mit.

### 4. [mittel] „Werkzeug fehlt“ flutet den Verlauf
`lib/execute-step.ts`: Prüfung mit `findMissingTools`

Die Meldung kommt bei jedem Durchgang neu. In der prod-Datenbank stehen seit dem 22.12. 188 Fehler, davon **162** mit diesem Text:

| Repo | Anzahl | Zeitraum (UTC) |
|---|---|---|
| Wellarita | 158 | 24.12. 15:02 bis 25.12. 12:09 |
| Betriebskostenabrechnung | 4 | 26.12. 16:49 bis 17:08 |

Bei Wellarita war es 21 Stunden lang dieselbe Ursache: `cd backend && …` in der stack.md. Echte Fehler gehen darin unter, das widerspricht dem Prinzip der Nachvollziehbarkeit.

**Vorschlag:** Wie bei `noWorkBranchReportedToday` (bug-050) dieselbe Meldung je Repo nur einmal am Tag schreiben. Ändert sich die Liste der fehlenden Werkzeuge, wird neu gemeldet.

### 5. [niedrig] bug-064 schützt vor Versehen, nicht vor Absicht
`lib/workspace.ts`: `envWithoutDatabase`

- Der Worker und seine Kindprozesse laufen unter demselben Benutzer. Aus diesem Lauf heraus sind die `PG*`-Variablen über `/proc/1/environ` lesbar. Ich habe nur die Namen ausgegeben, keine Werte.
- Install- und Testbefehle fremder Repos erben weiter `GITHUB_TOKEN` und `DEV_PROOF_KEY`, also auch jedes `postinstall`-Skript. Die git-Aufrufe des Workers brauchen das nicht, sie bekommen den Token über `authEnv`.

**Vorschlag:** Für das Test-Gate (`lib/test-gate.ts`) beide Variablen zusätzlich entfernen und nur dem Claude-Lauf geben. Gegen das Auslesen über `/proc` hilft nur ein eigener Benutzer für die Läufe.

### 6. [niedrig] Kleinigkeiten
- **Kein Test zu bug-063.** `dockerfile-worker.test.ts` prüft `uv` nicht. Die Testpolicy verlangt für jeden Bugfix einen Test, der vorher rot war. `uv` selbst ist im laufenden Abbild vorhanden (0.11.19).
- **Verwaister Kommentar.** `readDevops` steht zwischen `prepareRepoOnConvention` und dessen langem Kommentar. Dieser Kommentar hängt jetzt an der falschen Funktion und beschreibt noch das Lesen aus der Arbeitskopie.
- **`dev` ist an drei Stellen fest verdrahtet:** in `fetchHealthMd`, `fetchRepoFile` und `fetchReleaseInfos`. Nennt ein Repo `main` als Arbeits-Branch und hat noch ein altes `dev` mit der jeweiligen Datei, lesen Gesundheitsprüfung, Abbild-Prüfung und Release-Infos den alten Stand. Unter den sechs geprüften Repos mit Arbeits-Branch `main` hat nur LivingGardenTwin noch ein `dev`. Dort fehlen `stack.md`, `health.md` und Release-Infos, also greift der Rückfall auf `main`.

## Offen aus früheren Reviews

Am Code nachgeprüft, alle unverändert:

| Befund | Ort | Schwere |
|---|---|---|
| Bei leerem `ready/` läuft kein Schritt. Liegengebliebenes in `in-progress/`, wartende Seiten in `guide-pending.json` und der Hinweis aus bug-044 bleiben unbemerkt | `lib/preview.ts` (`readWaiting`), `lib/scheduling.ts` (`planQueue`) | hoch |
| `commit: "unknown"` unter `/api/health` gilt als fremder Stand: 45 Minuten Warten, dann `failed/` | `lib/dev-proof.ts` (`reportedCommit`) | mittel |
| Eine Seite gilt schon vor dem Nachweis als gebaut | `lib/page-step.ts` (`closePage` in `deliverPage`) | mittel |
| `CODE_FILE` filtert Nicht-Code-Dateien still aus den betroffenen Tests heraus | `lib/test-gate.ts` | mittel |
| `finishLeftoverPage` blockiert bei nicht ausführbaren Tests alle Requirements des Repos | `lib/page-step.ts` | mittel |
| Der Schutz vor einem prod-Deploy hängt am Branch-Namen `main`/`master` statt an der devops.md | `lib/page-step.ts` | niedrig |
| `mdName` der Warteliste geht nicht an `runStep` | `lib/worker-loop.ts` | niedrig |
| `SKIP_CI` ist unbenutzt, benutzt wird `SKIP_CI_TOKEN` | `lib/page-deploy.ts` | niedrig |

- **Zum ersten Punkt:** Aktuell liegt in keinem der betreuten Repos etwas fest. Ich habe `in-progress/` und `guide-pending.json` in den Arbeitskopien geprüft. Der Fehler wirkt erst beim nächsten Abbruch.
- **Aus dem Security-Bericht vom 23.12.:** `middleware.ts` prüft weiterhin nur, ob ein Sitzungs-Cookie vorhanden ist, nicht ob es gültig ist. Das wiegt schwerer als alles in dieser Review. In `delivery/bugs/ready/` liegt dazu nichts, der Worker behebt es also nicht von selbst.

## Was `systemblick` gezeigt hat

- **appbaua:** Alle fünf Dienste laufen in dev und prod. Beide Worker wurden am 28.12. nach dem Fix zu bug-064 neu gestartet und haben seither 0 Neustarts.
- **Mitdenka-Tabellen in `appbaua_prod`:** nicht mehr vorhanden. In dev und prod liegen je 18 Tabellen, alle von appbaua, und `schema_migrations` fehlt. Der manuelle Teil von bug-064 ist damit erledigt.
- **Betriebskostenabrechnung:** Nach bug-062 und bug-063 liefen req-001 bis req-004 am 26.12. durch. Der Nachweis in dev begann nicht, weil das Repo keine dev-URL nennt.
- **Nebenbei, nicht appbaua:** `lgt-prod-monitoring-watchdog` stand bei der Abfrage auf „restarting“.

## Empfohlene Reihenfolge

1. **Sitzungsprüfung in der Middleware** als Bug mit höchster Priorität anlegen.
2. **Warteschlange und Liegengebliebenes** (erster Altbefund).
3. **Befunde 2 und 3** gemeinsam, mit einem eigenen Feld statt Textvergleich.
4. **Befund 1**, bevor das nächste Repo von `dev` auf `main` umgestellt wird.
5. **Befund 4** und der Altbefund zu `commit: "unknown"`, beide klein.
6. Der Rest bei Gelegenheit.

## Grenzen dieser Review

- Befund 1 ist bis zum gewählten Branch nachgestellt. Dass der folgende Push `dev` auf dem Server neu anlegt, habe ich nur aus dem Code gelesen.
- Die Befunde 3 und 5 (Vererbung der Schlüssel an Install und Test) stammen aus dem Code, nicht aus einem beobachteten Vorfall.
- Im Repo habe ich nichts geändert, committet oder gepusht.
