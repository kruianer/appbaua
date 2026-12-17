---
titel: "Geheimnis-Schranke — was der Worker pusht, prüft niemand auf Schlüssel"
datum: 2026-12-17
---

## Problem/Nutzen

appbaua schützt seine Geheimnisse heute sorgfältig, aber nur auf **einem**
von zwei Wegen nach draußen. Der erste Weg ist der Text: `lib/redact.ts`
(bug-003) säubert Verlaufsmeldungen, die Live-Ausgabe und damit die
Oberfläche. Dazu ersetzt es die Werte, die der Prozess kennt
(`GITHUB_TOKEN`, `GH_TOKEN`, `TELEGRAM_BOT_TOKEN`), wörtlich und erkennt
typische Formen über Muster (`ghp_…`, `github_pat_…`, Userinfo in URLs,
`Authorization:`-Header). Die CLAUDE.md verlangt dasselbe für den
Nachweis in dev: „ohne Zugangsschlüssel und Passwörter“.

Der zweite Weg sind die **Commits**, und der ist offen. `commitAndPush`
und `pushStages` (`lib/workspace.ts`) pushen, was der Lauf committet hat,
ohne den ausgehenden Diff anzusehen. Gründe, warum dort ein Schlüssel
landen kann, gibt es mehrere:

- Der Lauf startet mit voller Shell und kennt Werte, die er für die Arbeit
  braucht: das Git-Token, `DEV_PROOF_KEY` für den Nachweis-Zugang
  (bug-045/req-080) und über die Zustandsübersicht auch die Umgebungen
  anderer Apps.
- Er schreibt selbst Dateien, die mitgehen: Test-Fixtures, `.env.example`,
  Skripte, und unter `delivery/` die Verlaufs- und Verwaltungsdateien
  (`guide-pending.json`, Nachweis-Notizen in Requirements).
  `lib/redact.ts` fasst keine dieser Dateien an.
- Ein Etappen-Commit aus req-036 liegt schon im Repo, bevor irgendwer
  sein Ergebnis ansieht.
- `.gitignore` sperrt `.env` und `*.pem`, sonst nichts. Ein Schlüssel in
  `fixtures/proof.json` geht ungehindert durch.

Dass das bisher passiert wäre, ist nicht belegt. Wenn es passiert, lässt
es sich aber kaum zurücknehmen. Ein Push ist veröffentlicht: Die
Git-Historie, Forks, Caches und der dev-Deploy haben den Wert dann
schon. Das passt nicht zur ersten Vorgabe der Vision („sicher vor
schnell, die reversible Variante“) und auch nicht zum Ziel, öffentlich
einsetzbar zu sein. Genau dafür muss die Prüfung **vor** dem Push
stattfinden: Ein Commit, der noch lokal liegt, lässt sich ohne Spuren
korrigieren.

Nutzen:

- **Rock-solid:** Der eine Fehler, den man nicht mehr zurücknehmen kann,
  wird vor der Tür abgefangen statt im nächsten Security-Bericht.
- **Nachvollziehbarkeit:** Wird ein Push gestoppt, nennt der Verlauf
  Datei, Zeile und die Art des Funds (z. B. „Wert von DEV_PROOF_KEY“,
  „Form eines GitHub-Tokens“), nie den Wert selbst. Der Betreiber sieht,
  **warum** ein fertiges Paket nicht auf dev ankam.
- **Ein Regelwerk für beide Wege:** Die Schranke nutzt dieselbe
  Erkennung wie `redact.ts`. Was im Verlauf unkenntlich gemacht würde,
  darf erst recht nicht ins Repo.

## Skizze

**Prüfung vor jedem Push.** In `pushWithRebaseRetry` (der gemeinsame
Engpass von `commitAndPush` und `pushStages`) wird vor dem ersten
`git push` der ausgehende Unterschied `git diff origin/<branch>..HEAD`
gelesen. Geprüft werden nur **hinzugefügte** Zeilen. Gesucht wird nach:

1. den wörtlichen Werten der Geheimnisse, die der Worker-Prozess hält.
   `redact.ts` bekommt dafür eine kleine exportierte Funktion
   `findSecrets(text) → Fund[]`, die dieselben Quellen und Regeln
   verwendet wie `redact()`. Hinzu kommt `DEV_PROOF_KEY`: Den reicht
   bisher nur `lib/dev-proof.ts` als `extraSecrets` herein. Im
   Nachweis-Auftrag (`lib/page-proof.ts`) steht dazu bislang nur die
   Bitte „gib ihn nie aus und schreibe ihn …“.
2. den bekannten Formen (die Muster aus `RULES`, dazu private
   Schlüsselblöcke `-----BEGIN … PRIVATE KEY-----`).

Ein Fund enthält Datei, Zeile und Regelname, **nie den Wert**.

**Bei einem Fund wird nicht gepusht.** Die Commits bleiben lokal im
Arbeitsverzeichnis, das Paket geht in `failed/` mit der neuen
Fehlerart `secret_blocked`. Der Verlauf zeigt eine kurze Tabelle:

| Datei | Zeile | Fund |
|---|---|---|
| `tests/fixtures/proof.json` | 4 | Wert von `DEV_PROOF_KEY` |

Dazu kommt bei aktivem Telegram (req-033) eine Meldung, weil das
Arbeitsergebnis sonst über Nacht stillschweigend liegen bleibt.
Automatisch bereinigen oder umschreiben soll der Worker **nicht**: Das
wäre genau die Magie ohne Sichtbarkeit, die die Ideen-Richtung
ausschließt. Den Fund im nächsten Lauf als Bug behandeln darf er.

**Sichtbar in der App.** In der aufgeklappten Repo-Zeile (req-030) steht
eine kleine Schranken-Anzeige: „Push-Prüfung: 132 Pushes geprüft, 0
gestoppt, zuletzt heute 03:14“. Ein gestoppter Push färbt sie rot und
verlinkt den Verlaufseintrag. So wird das Ausbleiben eines Fehlers
sichtbar, ein stiller Mechanismus wird zum belegbaren.

**Bewusst klein gehalten:**

- Kein externes Werkzeug (gitleaks o. ä.) als Pflicht. Ein späterer
  Einsatz bleibt möglich, die Idee setzt aber auf die Regeln, die es in
  `redact.ts` schon gibt (Einfachheit vor Cleverness).
- Keine Prüfung der vorhandenen Historie. Das bleibt Aufgabe des
  Security-Tasks (req-014). Die Schranke schützt nur, was neu hinausgeht.
- Fehlalarme werden nicht über eine Ausnahmeliste im Repo gelöst, die
  der Worker selbst pflegen könnte. Ein gestopptes Paket gibt der
  Betreiber frei, indem er es zurück nach `ready/` legt, nachdem die
  Stelle geändert ist.
- Ob auch der Chat-Pfad (req-040) dieselbe Schranke bekommt, ist eine
  eigene Entscheidung. Siehe die Idee
  [Zweiter Schreiber auf dev](chat-pushes-durch-testgate-und-verlauf.md).
  Technisch ginge es über einen `pre-push`-Hook im Chat-Arbeitsverzeichnis,
  der `findSecrets` aufruft.

**Tests:** Diff mit dem wörtlichen Token → kein Push, Fund ohne Wert im
Verlauf; Diff mit einer `ghp_…`-Form → gestoppt; Token nur in einer
**entfernten** Zeile → Push geht durch; sauberer Diff → Push wie bisher;
ein Wert von `DEV_PROOF_KEY` in einem Fixture → gestoppt.
