---
type: code-review
repo: AppBaua
commit: 1cee4cc
date: 2026-12-15
---

# Code-Review: AppBaua (1cee4cc)

Automatisch erstellt vom appbaua-Worker am 2026-12-15.

# Code-Review appbaua: Handbuch-Auslieferung (req-074, req-075, req-077, bug-055, bug-056, bug-057)

**Stand:** `dev` @ `1cee4cc`, 15.12.2026
**Umfang:** die Code-Änderungen seit `1985cf0~1`, also `lib/page-step.ts`, `lib/page-deploy.ts`, `lib/page-proof.ts`, `lib/execute-step.ts`, `lib/workspace.ts` (`commitAndPush`/`[skip ci]`), `lib/test-gate.ts` (betroffene Tests), `lib/guide.ts`/`lib/guide-step.ts` und `.github/workflows/deploy.yml`. Den älteren Code habe ich nicht neu geprüft.

## Prüfläufe

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` | grün |
| `NODE_ENV=test npx vitest run` | grün: 136 Dateien, 2382 Tests bestanden, 9 übersprungen (PHP fehlt) |
| `npm run lint` | keine Fehler; nur ältere Warnungen `react-hooks/exhaustive-deps` |

## Was gut ist

- Die Logik ohne Seiteneffekte (`page-deploy.ts`) ist sauber vom Ablauf (`page-step.ts`) getrennt. Die Seams in `ExecuteDeps` werden weitergeführt.
- `[skip ci]` wird nach bug-056 richtig gesetzt. `onlyAdminFiles` vergleicht den Index mit `origin/<branch>`, erfasst also auch Commits, die noch nicht gepusht sind. Im Zweifel gilt ein Push als Code und löst einen Deploy aus.
- Ein Lauf, der abbricht, ist abgedeckt: `finishLeftoverPage` holt die Auslieferung nach, und `requeueStale` lässt Requirements, die auf den Nachweis warten, in `in-progress/` liegen.
- Der Nachweis bleibt bei dev. `provePage` entfernt die Geheimnisse aus dem Verlauf (`devProofText(proof, secrets)`) und verwirft danach alle Änderungen in der Arbeitskopie.

## Befunde

### 1. [wichtig] `guide-built.json` vermerkt eine Seite als „gebaut“, obwohl Requirements der Seite in `failed/` liegen
`lib/page-step.ts:103-106`, `:193`, `:220`, `:404-406`

Laut bug-057 (Kommentar an `BuiltEntry.built` in `lib/guide.ts`) wird `built` erst gesetzt, wenn **alle** Requirements aus dem übergebenen Stand abgearbeitet und ausgeliefert sind. `closePage()` → `markPageBuilt()` läuft aber in `deliverPage` **vor** dem Nachweis in `provePage`. Außerdem fragt niemand, ob Requirements der Seite schon in `failed/` liegen.

- **Fall A:** Die Seite wird ausgeliefert, und der Nachweis in dev schlägt fehl oder dev antwortet nicht. `provePage` schiebt dann die betroffenen Requirements (bzw. alle) nach `failed/`, aber die Seite steht schon als `built`.
- **Fall B:** Ein Requirement wird mitten auf der Seite rot (nur die betroffenen Tests) und landet über `parkFailed` in `failed/`. `finishLeftoverPage` liefert die Seite danach bewusst ohne es aus, und `markPageBuilt` macht `handed` zu `built`.

**Folge:** Die Handbuch-Website meldet die Seite als gebaut, obwohl ein Teil fehlt. Der Handbuch-Task sieht `builtTree === tree` und nimmt die Seite nicht wieder auf. Das ist genau der Zustand, den bug-057 verhindern sollte.

**Vorschlag:** `markPageBuilt` erst nach `provePage` aufrufen, und nur wenn `proof.failed` leer ist und kein Requirement mit `guide: <kapitel>` in `failed/` liegt. Sonst bleibt `handed` stehen. Dazu ein Test in `execute-step-page.test.ts`, der einen misslungenen Seiten-Nachweis durchspielt.

### 2. [mittel] „Nur betroffene Tests“ übersieht Tests, die Dateien direkt lesen, und Nicht-Code-Dateien
`lib/test-gate.ts:146-176`

`vitest related` geht nur den Import-Graphen entlang. In diesem Repo lesen mehrere Tests ihre Zielobjekte direkt per `fs` ein: `dockerfile.test.ts`, `dockerfile-worker.test.ts`, `docker-compose.test.ts`, `deploy-workflow.test.ts`, `proof-access-config.test.ts` und `app/nocturne.css.test.ts`. Dazu kommt: Ändert ein Lauf neben Code auch Nicht-Code (Dockerfile, YAML, CSS, JSON), filtert `CODE_FILE` diese Dateien still heraus. Es läuft trotzdem nur der eingeschränkte Satz.

**Szenario:** Ein Requirement mitten auf der Seite ändert `Dockerfile` und `lib/x.ts`. Nur die Tests zu `lib/x.ts` laufen und sind grün. Der Push trägt Code, bekommt also kein `[skip ci]` (bug-056), und die CI in `deploy.yml` (`needs: test` mit `npm test`) wird rot. dev bekommt den Stand nicht. Der Verlauf meldet aber „grün“, und erst die volle Suite am Ende der Seite schickt alle Requirements der Seite zurück nach `ready/`.

**Vorschlag:** Sobald unter den geänderten Dateien eine ist, die nicht unter `delivery/` liegt und keine Code-Datei ist, `null` zurückgeben und damit die volle Suite laufen lassen. Das entspricht dem Grundsatz „im Zweifel mehr, nicht weniger“ (req-067).

### 3. [mittel] Ein nicht ausführbares Test-Gate blockiert über `finishLeftoverPage` die ganze Requirement-Queue
`lib/page-step.ts:437-443`, `lib/execute-step.ts` (Aufruf vor `oldestMd`)

`finishLeftoverPage` läuft vor jeder neuen Requirement-Arbeit. Ist das Gate `not-runnable`, gibt sie einen Fehler zurück, und die Seite bleibt in `guide-pending.json`. Beim nächsten Lauf passiert dasselbe. Solange das so bleibt, nimmt der Worker in diesem Repo **kein** Requirement aus `ready/` mehr auf, auch keines ohne `guide:`. Im Verlauf steht dann jedes Mal nur „Seite X nicht ausgeliefert“.

**Vorschlag:** Bei `not-runnable` weiterarbeiten statt abzubrechen. Die Seite bleibt in der Liste, und der Verlauf vermerkt das einmal. Oder man verwendet dieselbe Vorab-Prüfung `findMissingTools`, die normale Arbeit vor dem Claim parkt.

### 4. [niedrig] Der Schutz vor einem Deploy nach prod hängt an fest eingetragenen Branch-Namen
`lib/page-step.ts:167`

`workflow_dispatch` wird nur gestartet, wenn der Branch nicht `main` oder `master` heißt. Der prod-Branch steht aber in der `devops.md` des jeweiligen Repos. Mit einem anderen Namen (etwa `production`) und einem falsch eingestellten Arbeits-Branch greift der Schutz nicht. CLAUDE.md verlangt: „NEVER deploy to prod autonomously“.

**Vorschlag:** Den prod-Branch aus `devops.md` lesen. Noch besser: `dispatch` nur erlauben, wenn der Branch der dort genannte dev-Branch ist.

### 5. [niedrig] `workflow_dispatch` wird auch in einer auskommentierten Zeile erkannt
`lib/page-deploy.ts:223`

`onBlock` nimmt Kommentarzeilen mit in den Block, und das Muster `/(^|[\s[,])workflow_dispatch\b/` trifft dann auch `# workflow_dispatch:`. Das kostet einen Push mit `[skip ci]`, einen Dispatch, den GitHub ablehnt (422), und einen Ersatz-Push. Am Ende wird trotzdem ausgeliefert, aber mit einem überflüssigen Commit und einem irreführenden Verlauf.

**Vorschlag:** In `onBlock` Kommentarzeilen und Kommentare am Zeilenende entfernen.

### 6. [Kleinigkeit] Veralteter Kommentar in `deploy.yml`
`.github/workflows/deploy.yml:12-15`

Dort steht, dass der Worker Requirements einer Seite „mit [skip ci]“ pusht. Seit bug-056 gilt das nur noch für Pushes, die ausschließlich Verwaltungsdateien tragen. Bitte an CLAUDE.md angleichen.

### 7. [Kleinigkeit] Doppelte Definitionen
- `SKIP_CI` in `lib/page-deploy.ts:36` wird nirgends benutzt. Verwendet wird `SKIP_CI_TOKEN` aus `lib/workspace.ts`. Die erste Konstante sollte weg.
- `pushFailed` steht wortgleich in `lib/execute-step.ts:1650` und `lib/page-step.ts:68`. Eine Fassung in `workspace.ts` neben `NO_CHANGES_DETAIL` würde genügen.

## Hinweis zur Bauart (kein Fehler)

bug-056 sorgt dafür, dass Code immer nach dev ausgeliefert wird. Da fast jedes Requirement Code mitbringt, gibt es in der Praxis weiter etwa einen dev-Deploy je Requirement. Das Versprechen von req-074 („EIN Deploy je Seite“) gilt damit nur noch, wenn der letzte Push der Seite nur Verwaltungsdateien enthält. CLAUDE.md beschreibt das so, und es ist eine bewusste Entscheidung. Für den Betreiber ist trotzdem gut zu wissen: Der Gewinn von req-074 liegt jetzt vor allem beim Nachweis je Seite und bei den schnelleren Prüfungen mitten auf der Seite, kaum noch bei weniger Deploys.

## Empfohlene Reihenfolge

1. Befund 1 beheben: Er bricht das, was bug-057 gerade erst zugesagt hat.
2. Befund 2: Ein kleiner Eingriff, der eine echte Lücke im Gate schließt.
3. Befund 3: Robustheit der Queue.
4. Den Rest bei Gelegenheit.

`systemblick` habe ich für diese Review nicht verwendet. Der laufende Zustand des Systems spielte für die Prüfung des Codes keine Rolle.
