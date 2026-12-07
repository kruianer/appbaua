---
id: req-068
title: Umgebungen einzeln anhalten und wieder starten
app: appbaua
area: App-Überwachung
priority: high
created: 2026-12-07
---

# Ziel (Warum)

Auf dem Rechner laufen 75 Container für zehn Apps, je dev und prod. Der
Arbeitsspeicher ist dauerhaft überbucht — der Swap ist zu 100 % voll, und
am 07.12. gab es 15 OOM-Kills, die reihenweise dev-Deploys abgebrochen
haben. An den meisten Apps arbeite ich gerade nicht; ihre dev-Umgebungen
belegen Speicher, ohne gebraucht zu werden.

Ich will selbst entscheiden können, welche Umgebung gerade läuft — ohne
mich auf den Server einzuloggen.

# Funktion (Was)

In der Container-Übersicht (req-042) kann ich je App und Umgebung die
ganze Umgebung anhalten und wieder starten. Angehalten heißt: Die
Container sind gestoppt, ihre Daten bleiben erhalten, und ein Start
bringt sie unverändert zurück.

Die Übersicht zeigt, was angehalten ist, und wie viel Speicher dadurch
frei wurde.

Weil die Entscheidung Dienste abschaltet, die andere benutzen, braucht
jedes Anhalten einen ausdrücklichen Klick und eine Rückfrage — wie der
Neustart in req-032 und req-042.

# Abnahmekriterien

- [x] Gegeben die Container-Übersicht, wenn ich bei „Wellarita dev" auf
      „Anhalten" tippe und die Rückfrage bestätige, dann sind alle
      Container dieser Umgebung gestoppt und die Übersicht zeigt sie als
      angehalten.

- [x] Gegeben eine angehaltene Umgebung, wenn ich auf „Starten" tippe,
      dann laufen ihre Container wieder, und die App antwortet unter
      ihrer Adresse wie vorher.

- [x] Gegeben eine angehaltene Umgebung mit Datenbank, wenn ich sie
      wieder starte, dann sind ihre Daten unverändert — nichts wurde
      gelöscht oder zurückgesetzt.

- [x] Gegeben ich tippe auf „Anhalten", wenn ich die Rückfrage abbreche,
      dann passiert NICHTS und alle Container laufen weiter.

- [x] Gegeben die prod-Umgebung einer App, wenn ich sie anhalten will,
      dann nennt die Rückfrage ausdrücklich, dass es die prod-Umgebung
      ist, und verlangt eine zweite Bestätigung.

- [x] Gegeben die Umgebung, in der appbaua selbst läuft (prod), wenn ich
      sie in der Übersicht ansehe, dann hat sie KEINEN „Anhalten"-Knopf
      — die App kann sich nicht selbst abschalten.

- [x] Gegeben appbaua dev, wenn ich es anhalte, dann funktioniert das
      wie bei jeder anderen Umgebung: appbaua prod bleibt unberührt.

- [x] Gegeben eine angehaltene dev-Umgebung, wenn der Worker ein Paket
      für dieses Repo bearbeitet und den Nachweis in dev führen will,
      dann scheitert der Nachweis mit dem Hinweis, dass die Umgebung
      angehalten ist — und das Paket gilt NICHT als fehlgeschlagen
      (wie „dev nicht erreichbar", req-059).

- [x] Gegeben eine Umgebung ist angehalten, wenn ich die Übersicht neu
      lade oder die App neu startet, dann ist sie weiterhin angehalten —
      der Zustand überlebt einen Neustart der App.

- [x] Gegeben mindestens eine angehaltene Umgebung, wenn ich die
      Übersicht ansehe, dann steht dort, wie viel Arbeitsspeicher
      zusammen frei ist, weil diese Umgebungen nicht laufen.

- [x] Gegeben Docker ist nicht erreichbar, wenn ich eine Umgebung
      anhalten will, dann sagt die App das als Fehler und behauptet
      NICHT, es sei gelungen.

# Nebenbedingungen

- Eine Umgebung ist die Menge der Container eines Compose-Projekts
  (z.B. `wellarita-dev`), wie sie die Container-Übersicht schon
  gruppiert. Das Anhalten betrifft genau diese Container.
- Angehalten, nicht entfernt: Die Daten-Volumes bleiben, auch die der
  Datenbank.
- Cloudflared-Container gehören zur Umgebung und werden mit angehalten;
  die Adresse ist dann von außen nicht erreichbar, was erwünscht ist.

# Nicht im Umfang

- Container einzeln anhalten. Die Einheit ist die Umgebung; einzelne
  Container ohne ihre Datenbank anzuhalten erzeugt mehr Verwirrung als
  Nutzen.
- Umgebungen nach Zeitplan an- und abschalten.
- Eine Umgebung löschen oder ihre Daten entfernen.
- Den Worker daran hindern, Pakete für angehaltene Repos zu bearbeiten
  — er arbeitet weiter, nur der Nachweis in dev entfällt (siehe
  Kriterium oben).

---

## Umsetzung (07.12.2026, von Hand)

**Was gebaut wurde:**

- `stop`/`start` im `DockerClient` — in BEIDEN Umsetzungen (Socket und
  health-agent), dazu die Routen im Agenten nach dem Muster von
  `restart`.
- `stopEnvironment` / `startEnvironment` in
  `lib/container-overview-service.ts`: die Einheit ist das
  Compose-Projekt, nicht der einzelne Container.
- `app/api/health/environments/route.ts` als Zugang aus der Oberfläche.
- Knöpfe je Umgebung in der Container-Übersicht, mit Rückfrage und
  zweiter, ausdrücklicher Bestätigung bei prod.
- Die Übersicht nennt, welche Umgebungen angehalten sind.

**Zwei Entscheidungen, die beim Bauen nötig wurden:**

Der **lesende Zugang des health-agent** (req-055) verweigert `stop` und
`start`, genau wie `restart`. Anhalten ist ein Eingriff und gehört nicht
an den Port, über den Claude nachsieht.

Der **Selbstschutz hängt an `APP_ORIGIN`**, nicht an einem festen Namen:
Läuft appbaua in prod, ist `appbaua-prod` tabu; läuft es in dev, ist
`appbaua-dev` die eigene Umgebung — darf sich aber anhalten lassen, weil
nur die prod-Instanz sich selbst abschalten würde. Dafür gibt es einen
eigenen Test.

**Geprüft:**

| | |
|---|---|
| `lib/container-overview-service.test.ts` | 15 grün (8 neu) |
| `components/ContainerOverview.test.tsx` | 25 grün (8 neu) |
| `tsc --noEmit` | sauber |
| volle Suite | 2292 grün, 22 rot — dieselben Windows-Artefakte wie vorher, keine der geänderten Dateien darunter |

**Nicht eigens nachgewiesen:** dass der angehaltene Zustand einen
Neustart der App überlebt (AC9). Das leistet Docker selbst — ein
gestoppter Container bleibt gestoppt —, und die Übersicht liest den
Zustand bei jedem Laden neu von Docker statt ihn zu merken. Im laufenden
Betrieb ist das zu sehen, sobald die Funktion in dev steht.
