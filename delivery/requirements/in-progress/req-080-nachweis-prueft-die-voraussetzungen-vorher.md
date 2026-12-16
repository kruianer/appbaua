---
id: req-080
title: Der Nachweis prüft seine Voraussetzungen, bevor er beginnt
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-16
changes: req-059, req-075
---

# Ziel (Warum)

Der Nachweis in dev setzt Dinge voraus, die in den meisten meiner Repos
gar nicht eingerichtet sind. Heute merkt der Worker das erst mitten im
Lauf: Bei Ischenka hat einer 48 Minuten auf eine Auslieferung gewartet,
die nie kommen konnte, und am Ende lagen fertig gebaute Requirements in
`failed/`. Ich will, dass der Worker vorher nachsieht, mir sagt was
fehlt, und weiterarbeitet statt zu warten.

# Funktion (Was)

Bevor der Worker einen Nachweis beginnt, sieht er nach, ob dessen
Voraussetzungen erfüllt sind: eine lesbare dev-Adresse, eine
antwortende dev-Umgebung, und — wenn die App eine Anmeldung hat — ein
Weg hinter diese Anmeldung.

Fehlt etwas davon, beginnt er den Nachweis erst gar nicht. Er urteilt
„ohne Zugang", die betroffenen Requirements gelten als fertig, und der
Verlauf nennt jede fehlende Voraussetzung einzeln beim Namen.

Kann die dev-Umgebung nicht sagen, welchen Stand sie gerade ausliefert,
läuft der Nachweis trotzdem — aber der Worker lässt niemanden mehr
darauf warten. Er prüft, was gerade da ist, und vermerkt im Verlauf,
dass der Stand nicht bestätigt werden konnte.

Antwortet dev gar nicht oder läuft dort nachweislich ein älterer Stand,
bleibt es beim Fehlschlag wie bisher — das ist ein echtes Problem und
soll auffallen.

Das gilt für beide Arten von Nachweis: den je Requirement und den je
Handbuchseite.

# Abnahmekriterien

- [x] Gegeben ein Repo, dessen `delivery/devops.md` keine lesbare
      dev-Adresse enthält, wenn ein Nachweis ansteht, dann nennt der
      Verlauf „keine dev-URL in delivery/devops.md hinterlegt" als Grund.
- [x] Gegeben derselbe Fall, wenn der Lauf endet, dann liegt das
      Requirement in `done/` und nicht in `failed/`.
- [x] Gegeben derselbe Fall, wenn der Lauf endet, dann passiert NICHT,
      dass ein Claude-Lauf für den Nachweis gestartet wurde.
- [x] Gegeben ein Repo ohne hinterlegten Nachweis-Zugang und eine
      dev-Umgebung, die auf „/api/health" mit „nicht angemeldet"
      antwortet, wenn ein Nachweis ansteht, dann nennt der Verlauf den
      fehlenden Zugang als Grund und das Requirement liegt in `done/`.
- [x] Gegeben ein Repo, dessen dev-Umgebung ohne Anmeldung antwortet,
      wenn ein Nachweis ansteht, dann läuft er normal, auch wenn kein
      Nachweis-Zugang hinterlegt ist.
- [x] Gegeben eine dev-Umgebung, die ihren ausgelieferten Stand nicht
      meldet, wenn ein Nachweis ansteht, dann läuft er, und der Verlauf
      vermerkt, dass der Stand nicht bestätigt werden konnte.
- [x] Gegeben derselbe Fall, wenn der Nachweis läuft, dann passiert
      NICHT, dass er auf eine Auslieferung wartet.
- [x] Gegeben eine dev-Umgebung, die nicht antwortet, wenn ein Nachweis
      ansteht, dann lautet das Urteil „unerreichbar" und das Requirement
      liegt in `failed/`.
- [x] Gegeben eine dev-Umgebung, die nachweislich einen älteren Stand
      ausliefert, wenn ein Nachweis ansteht, dann lautet das Urteil
      „misslungen" und das Requirement liegt in `failed/`.
- [x] Gegeben zwei fehlende Voraussetzungen gleichzeitig, wenn der Lauf
      endet, dann nennt der Verlauf beide einzeln.
- [x] Gegeben ein Requirement ohne Handbuchseite, wenn sein Nachweis
      ansteht und eine Voraussetzung fehlt, dann gilt dasselbe Urteil wie
      bei einer Handbuchseite.
- [x] Gegeben eine Handbuchseite mit vier wartenden Requirements und
      einer fehlenden Voraussetzung, wenn der Lauf endet, dann liegen
      alle vier in `done/`.

# Constraints

- „Ohne Zugang" zählt als erbracht — das gilt schon heute (req-075) und
  bleibt unverändert.
- Der Nachweis ändert keinen Code; auch diese Prüfung ändert nichts im
  geprüften Repo.
- Zugangsschlüssel und Passwörter erscheinen nicht im Verlauf, auch
  nicht gekürzt.

# Out of Scope

- Das Einrichten der fehlenden Voraussetzungen in den betroffenen Repos
  selbst (dort je ein eigener Bug, z. B. bug-002 in ischenka, bug-026 in
  mitdenka, bug-069 in livinggardentwin).
- Eine Übersicht, welchem Repo was fehlt — die Meldung steht im Verlauf
  des jeweiligen Laufs.
- Ein Bericht als Datei im betroffenen Repo.
- Eine Änderung der Zeitgrenze eines Laufs (req-063).
