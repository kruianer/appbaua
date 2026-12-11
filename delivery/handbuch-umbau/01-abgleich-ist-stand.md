---
dokument: Appbaua Steuerung über Handbuch und Mockup (11.12.2026)
erstellt: 2026-12-11
zweck: Erster Auftrag, Schritte 1-3 — Bestandsaufnahme, Abgleich, Rückfragen
status: wartet auf Freigabe
---

# Abgleich: Handbuch-Ansatz gegen den Ist-Stand

Alle Belege als `Datei:Zeile`. Keine Änderung am Code.

## Zusammenfassung in fünf Sätzen

Der Ansatz passt besser zum vorhandenen Code, als es beim Lesen
aussieht: Der Rollout liest seine Struktur **zur Laufzeit**, ein
`handbuch/`-Ordner und ein neuer Skill reisen also von selbst in alle
Repos. Die Stufen 1 und 2 brauchen tatsächlich keinen Eingriff in den
Worker. Drei Dinge, die das Dokument als vorhanden annimmt, gibt es
nicht: einen Mockup-Skill, einen Erzeuger ohne KI, und eine saubere
Trennung von `handbuch/` und `delivery/`. Der Umbau wirft 6025 Zeilen
Business-Requirement-Code weg, davon 1521 aus den vier Paketen von
gestern. Und eine Stelle im Code wurde ausdrücklich gebaut, um genau das
zu verhindern, was Stufe 6 verlangt.

---

## 1. Was es gibt (Bestandsaufnahme)

### Skills: 14, kein Mockup-Skill

```
analyze-feedback            capture-bug
capture-business-requirements  capture-requirement
format-business-requirements   setup-auth
setup-devops                setup-doc-site
setup-health                setup-idea-direction
setup-remote-access         setup-security
setup-stack                 setup-vision
```

Mockups entstehen heute **von Hand** und liegen in `delivery/design/`:

| Repo | Mockups |
|---|---|
| CellarVoice | 7 Dateien (`events-mockup.html`, `kalender-mockup.html`, …) — je **Ansicht**, nicht je Bildschirm |
| Uftischa | nur Ordner `design 1.0` |
| Landhus | leer (nur `.gitkeep`) |

### Task-Typen: 12

| id | label | Quelle | Mechanik | 1×/Tag |
|---|---|---|---|---|
| `bug` | Bugs | `delivery/bugs` | Queue | nein |
| `requirement` | Requirements | `delivery/requirements` | Queue | nein |
| `feedback` | Feedback | `delivery/feedback` | Queue | nein |
| `code-review` | Code-Review | — | Bericht | **ja** |
| `security` | Security | — | Bericht | **ja** |
| `doku` | Doku | — | Claude schreibt Seiten | **ja** |
| `ideen` | Ideen | `delivery/idea` | neue .md | **ja** |
| `idee-freigabe` | Freigegebene Ideen | `delivery/idea/ready` | Queue | nein |
| `business-requirements` | Business Requirements | `delivery/business-requirements` | eigenes Tempo | nein |
| `abhaengigkeiten` | Abhängigkeiten | dito | ready→planning | **ja** |
| `planer` | Planer | dito | planning→done | nein |
| `selbstauftrag` | Selbstauftrag | `delivery/requirements/ready` | neue .md | **ja** |

Reihenfolge: `lib/task-types.ts:89-102`. Quellen: `lib/task-source.ts:114-149`.

### Ablauf eines Requirement-Laufs (`lib/execute-step.ts`)

```
prepareRepo → Werkzeug-Preflight → Anspruch ready→in-progress → Claude
→ bringWorkHome → TEST-GATE (+ bis 5 Reparaturen) → Push
→ DEV-NACHWEIS → Release-Info → .md nach done/ → Commit + Push
```

Belege: Test-Gate `execute-step.ts:1206-1264`, Nachweis `:1274-1361`,
Reparaturschleife max. 5 (`lib/repair-loop.ts:16,45`),
Suite-Zeitgrenze 30 min (`lib/test-gate.ts:65`).

### Branch-Wahl (`lib/workspace.ts:871-960`)

1. `devops.md` nennt einen Branch → der
2. Remote hat `dev` → `dev`
3. sonst → **`NoWorkBranchError`**, der Schritt startet nicht

### Rollout (`lib/appbaua-standard.ts`)

**Liest zur Laufzeit** (Z. 30-33: *„it is READ at runtime … never a list
baked into this file"*). Kopiert: alle Skill-Dateien, die **Ordner** von
`delivery/` und `site/` als leere Gerüste, eine `CLAUDE.md` nur wenn das
Ziel keine hat, und genau eine Datei aus `delivery/` — die
BR-Anleitung (req-064).

Aus `delivery/` werden **nur Ordner** erzeugt, keine Dateien (Z. 44-57).

### Tests: 141 Dateien, 2359 Tests, `npm test`

---

## 2. Abgleich Punkt für Punkt

| Punkt im Dokument | Ist-Stand | Abweichung | Vorschlag (vorhandene Namen) |
|---|---|---|---|
| Mockup-Skill „vorhanden, erweitern" | **Es gibt keinen.** 14 Skills, keiner für Mockups; die 7 CellarVoice-Mockups sind handgemacht | **Neubau, nicht Erweiterung.** Außerdem je Ansicht statt je Bildschirm | neuer Skill, Arbeitsname `capture-mockup`; CellarVoices 7 Dateien als Vorlage für das Format |
| Stufe 2: „Skript ohne KI" erzeugt die Ansicht | Kein Erzeuger vorhanden. Der Doku-Task lässt **Claude** schreiben (`execute-step.ts:684, 826, 1160`) | Vollständiger Neubau | eigenes Skript, kein Task-Typ; getrennt vom Doku-Task |
| `handbuch/` für Uwe, `delivery/` für den Worker, „niemand ändert die Dateien des anderen" | `delivery/` ist **geteilt**: Uwe schreibt `bugs/ready/`, `feedback/ready/`, `idea/ready/`, `vision.md`, `devops.md`, `stack.md`; der Worker schreibt `requirements/`, `security/`, `idea/`, `business-requirements/` | Trennung gibt es heute nicht und ist mit „Bug-Ordner bleibt" auch nicht vollständig erreichbar | **Rückfrage 1** |
| Landkarte: „1 Seite, etwa 20 Fähigkeiten" | Landhus: **219 BR-Kennungen in 31 Gruppen** (59 KB). Ischenka: 263 Requirements, 251 mit BR-Herkunft | Faktor 10 Reduktion — der eigentliche Gewinn, aber Handarbeit | Stufe 1 nur für Landhus+Uftischa; nicht hochrechnen |
| „Es gibt nur einen dauerhaften Branch: main" | `DEV_BRANCH = "dev"` (`workspace.ts:549`); ohne `dev` **`NoWorkBranchError`** (`:947-954`). Begründung dort wörtlich: *„Falling back to the default branch is exactly what cost Landhus eleven drafts"* | Der Code verhindert ausdrücklich, was Stufe 6 verlangt | **Rückfrage 2**; Zwischenlösung: `main` je Repo in `devops.md` unter `## Environments` nennen — Fall 1 der Branch-Wahl, kein Codeeingriff |
| Rollout trägt `handbuch/` mit | liest zur Laufzeit | **keine** | `handbuch/`-Ordner in appbaua anlegen, reist von selbst |
| Status-Dateien unter `delivery/status/` | gibt es nicht | neu | neuer Ordner, reist über den Rollout mit |
| „Nach einem Schritt nur schnelle Tests zu den geänderten Dateien" | Test-Gate läuft die **ganze** Suite (`test-gate.ts:351-397`); req-067 hat Etappen-Tests gebracht | teilweise vorhanden | Stufe 5 baut darauf auf, nicht bei null |
| „vollständige Suite einmal pro Paket" | heute einmal **je Requirement**. Gemessen Ischenka: 14 Deploys in 25 h, je 37-42 min | fehlt | **req-074/075/076 liegen als Entwurf bereit** — deckt sich mit Stufe 5/6 |
| „Commits pro Beispiel, Wiederaufsetzen" | Claude committet selbst (req-036); `keepStages`/`pushStages` sichern Etappen (`execute-step.ts:449-466`) | Grundlage da | Stufe 6 erweitert, baut nicht neu |
| „Dev und Prod sind Umgebungen, keine Branches" | Umgebungen sind an Branches gebunden (`delivery/devops.md:12-15`) | Widerspruch zur devops.md | gehört zu Rückfrage 2 |
| Business Requirements entfallen | **24 Dateien, 6025 Zeilen, 167 Tests** | zu löschen | siehe Abschnitt 3 |
| „Übersichten über Requirements" entfallen | — | — | req-077 am 11.12. **gelöscht**, war nicht committet |
| Vorführung, Entscheidungsliste | gibt es nicht; Release-Infos (req-046) kommen am nächsten | neu, aber mit Vorbild | `components/ReleaseInfo.tsx` als Muster |
| Phasenanzeige mit Zeiten | `worker_status` + `WorkerDashboard.tsx` (req-061/062) zeigen laufende Läufe | Grundlage da | erweitern |
| „Worker fasst zu Paketen von 2 bis 5 zusammen" | `planer` tut genau das mit Vorzugslimit 5 (`worker_state.planner_limit`) | **Mechanik vorhanden, Quelle ändert sich** | Logik aus `planner-step.ts` könnte für Handbuch-Aufträge weiterleben statt gelöscht zu werden |

---

## 3. Was beim Löschen wegfällt

**24 Dateien, 6025 Zeilen, 167 Tests** (7 % von 2359).

| Datei | Zeilen |
|---|---|
| `lib/business-requirements.ts` | 548 |
| `lib/planner-step.ts` | 521 |
| `lib/business-requirements-step.ts` | 400 |
| `lib/dependencies-step.ts` | 342 |
| `lib/business-requirements-split.ts` | 213 |
| `lib/business-requirements-layering.ts` | 158 |
| `lib/business-requirements-files.ts` | 119 |
| `lib/business-requirements-cli.ts` | 113 |
| `lib/business-requirements-pace.ts` | 106 |
| `lib/business-requirements-presence.ts` | 86 |
| `lib/planner-limit.ts` | 35 |
| `components/BusinessRequirementsPace.tsx` | 175 |
| `components/PlannerLimit.tsx` | 138 |
| **Produktivcode** | **2954** |
| 11 Testdateien | 3071 |

Davon **1521 Zeilen aus req-070 bis req-073** — den vier Paketen vom
10./11.12.2026.

### Was mitbetroffen ist

- `lib/execute-step.ts:873-884` — drei Aufrufstellen
- `lib/worker-state.ts`, `lib/pg-store.ts` — Tempo und Vorzugslimit
- `components/Settings.tsx:168,171` — zwei UI-Abschnitte
- `lib/claude-runner.ts` — vier Konstanten (`BR_KEY_FIELD`, `BR_DOC_FIELD`, zwei Marker)
- `lib/appbaua-standard.ts:45,82` — die BR-Anleitung im Rollout
- Datenbank: drei Spalten in `worker_state` (`br_weekly_runs`, `br_daily_runs`, `planner_limit`)
- Anzupassen (nicht zu löschen): Stellen in 9 weiteren Testdateien

### Zwei Teile, die ich nicht wegwerfen würde

1. **`planner-step.ts`s Reihenfolge-Logik.** Stufe „Ordnen" verlangt
   genau das: offene Aufträge nach Abhängigkeit sortieren, zu Paketen
   von 2-5 bündeln, Vorsprungslimit je Repo. Das ist gebaut und geprüft
   — nur die Quelle wird das Handbuch statt `planning/`.

2. **`lib/business-requirements-files.ts`s Prüfmuster.** Dieselbe Form
   braucht Stufe 3 für den Abgleich Handbuch ↔ Mockup: lesende Prüfung,
   Probleme als Liste, keine Änderung.

---

## 4. Rückfragen

### Rückfrage 1 — Trennung `handbuch/` ↔ `delivery/`

Das Dokument sagt: *„Uwe schreibt nur unter `handbuch/`. Der Worker
schreibt nur unter `delivery/`. Niemand ändert die Dateien des
anderen."* Gleichzeitig: *„Der Bereit-Ordner für den Coding-Agent und
die Ordner für Bugs bleiben."*

Heute schreibt Uwe in `delivery/`: `bugs/ready/`, `feedback/ready/`,
`idea/ready/`, `vision.md`, `devops.md`, `stack.md`, `security.md`,
`health.md`, `idea-direction.md`.

**Was gilt?** Drei Möglichkeiten: (a) nur `requirements/` wird
stillgelegt, der Rest bleibt wie er ist und die Trennung gilt nur
sinngemäß; (b) Uwes Eingänge wandern nach `handbuch/`; (c) ein dritter
Ordner für Uwes Eingänge.

### Rückfrage 2 — `dev` abschaffen

`NoWorkBranchError` verhindert ausdrücklich, dass der Worker auf dem
Default-Branch arbeitet — gebaut nach bug-050, nachdem Landhus elf
Entwürfe verloren hatte. Wird `dev` gelöscht, arbeitet der Worker in
diesem Repo **gar nicht mehr**.

Ohne Codeänderung geht: `main` je Repo in `devops.md` unter
`## Environments` eintragen, Spalte „Branch". Dann greift Fall 1 der
Branch-Wahl. Das ist heute machbar und betrifft keinen Code.

**Erst eintragen, dann irgendwann `dev` löschen — oder Code ändern?**

### Rückfrage 3 — Die fünf HTML-Beispieldateien

Das Dokument nennt sie (`handbuch-beispiel-bestellen.html` und vier
weitere). **Angekommen ist nur das Dokument.** Ohne sie muss ich das
Aussehen aus der Beschreibung ableiten.

### Rückfrage 4 — Uftischas Skill-Satz ist veraltet

Uftischa hat **8 Skills statt 14** — es fehlen `analyze-feedback`,
`setup-auth`, `setup-health`, `setup-remote-access`,
`capture-business-requirements`, `format-business-requirements`. Ein
Rollout holt das nach, überschreibt aber nie etwas und löscht nie.

**Vor Stufe 1 ausrollen?**

### Die sieben offenen Entscheidungen aus dem Dokument

Diese gehören dir; ich habe zu dreien einen Befund:

- **Bestehende Ordner:** `delivery/requirements/` hat 72 in `done/`,
  3 Entwürfe (req-074/075/076), sonst leer. Stilllegen kostet nichts.
- **Format der Bildschirme:** CellarVoices 7 Mockups sind HTML. Das
  Format ist also faktisch schon HTML.
- **Ausführungsort für Windows:** Landhus hat **keinen eigenen Runner**
  (11 Runner auf dem Beelink, keiner für landhus) und nur `ci.yml`,
  keinen Deploy. Für Stufe 7 wäre beides neu.

---

## 5. Plan für Stufe 1 und 2

Jeder Schritt einzeln lieferbar, höchstens ~50 Zeilen Code, Freigabe
vor dem nächsten.

### Stufe 1 — Handbuch (kein Eingriff in den Worker)

| # | Schritt | Ergebnis | Code |
|---|---|---|---|
| 1.1 | `handbuch/`-Gerüst in appbaua anlegen (`landkarte.md` als Vorlage, ein Beispielkapitel) plus `delivery/status/` | Rollout trägt beides von selbst in alle Repos | 0 Zeilen, nur Dateien |
| 1.2 | Skill „Handbuch pflegen" schreiben | Uwes Wunsch → Entwurf aus Text und Bildschirmen, Obergrenzen geprüft | Skill-Datei |
| 1.3 | Skill „Handbuch aus Code" schreiben | Ist-Handbuch für ein bestehendes Repo | Skill-Datei |
| 1.4 | Mockup-Skill (Neubau) | Bildschirme mit festen Namen, einzeln änderbar | Skill-Datei |
| 1.5 | Landhus: Handbuch aus `br-01-landhus.md` (219 Kennungen → ~20 Fähigkeiten) | Landkarte + Kapitel, von Uwe gelesen und korrigiert | 0 |
| 1.6 | Uftischa: Handbuch aus dem Code (394 TS-Dateien, 63 Requirements in `done/`) | dito | 0 |

**Fertig, wenn** Uwe für beide Piloten Landkarte und Seiten gelesen und
korrigiert hat.

**Reihenfolge-Vorschlag:** 1.1 → 1.2 → 1.5 (Landhus zuerst, weil neu und
klein) → 1.4 → 1.3 → 1.6.

### Stufe 2 — Ansicht (kein Eingriff in den Worker)

| # | Schritt | Ergebnis | Code |
|---|---|---|---|
| 2.1 | Erzeuger: Markdown + Bildschirme + Status → HTML, ohne KI | eine Seite je Kapitel | ~150 Zeilen, in Schritten |
| 2.2 | Seitenleiste aus der Landkarte, Suche, Statusfilter | Navigation | ~80 |
| 2.3 | Markierungen aus dem Git-Vergleich (neu/geändert/entfernt) | sichtbarer Unterschied | ~100 |
| 2.4 | GitHub Action auf eigenem Runner, nur bei Änderung unter `handbuch/` | Veröffentlichung bei Push | Workflow |
| 2.5 | Vorschau-Adresse je Entwurfs-Branch | Vorher/Nachher vor der Freigabe | Workflow |

**Fertig, wenn** Uwe eine Seite als Entwurf ändert, die Vorschau sieht
und freigibt.

**Offen vor 2.1:** Wo läuft der Erzeuger — zentral in appbaua (das
Dokument sagt *„Der Erzeuger liegt einmal zentral"*) oder je Repo? Und
wohin veröffentlicht er (Rückfrage „Zugriff auf das Handbuch")?

### Stufen 3-8: grob

| Stufe | Kern | Vorhandenes, auf dem es aufbaut |
|---|---|---|
| 3 Anschluss | Worker erkennt Handbuch-Änderungen, prüft Abgleich, leitet Functional Requirement ab | neuer Task-Typ wie `abhaengigkeiten`; Prüfmuster aus `business-requirements-files.ts` |
| 4 Offenlegung | Entscheidungsliste, Vorführung, Phasen | `ReleaseInfo.tsx`, `worker_status`, `WorkerDashboard.tsx` |
| 5 Tests | Tests aus Beispielen, Rot-Grün, verhältnismäßige Auswahl | req-067 (Etappen-Tests) ist da; **req-074/075/076 liegen bereit** |
| 6 Pakete | Paket-Branch, Commits je Beispiel, nur noch `main` | `keepStages`/`pushStages`; **Rückfrage 2 zuerst** |
| 7 Prüfung auf dev | Prod-Kopie, Smoke-Tests, Browser gegen Mockup, Repo-Sperre | Nachweis (req-059) als Vorbild; Landhus braucht Runner + Deploy |
| 8 Prod | Freigabe-Knopf, Zeiger, Zurückschalten | `/api/version` je Repo; Human-Gate aus `devops.md` |

---

## 6. Was ich NICHT getan habe

- Keinen Code geändert, keinen gelöscht.
- req-074/075/076 stehen unverändert in `delivery/requirements/draft/`.
  Uwe am 11.12.: *„Das mit dem Main Branch und die Testerei lassen
  wir."*
- req-077 (BR-Übersicht) gelöscht — war nicht committet, das Dokument
  führt „Übersichten über Requirements" unter „Was entfällt".
- Die Widersprüche gemeldet statt aufgelöst (Regel 4 des Dokuments).
