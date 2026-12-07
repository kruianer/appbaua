---
id: req-069
title: Reine Darstellungsänderungen brauchen keinen Nachweis in dev
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-07
changes: req-059
---

# Ziel (Warum)

Mitdenkas req-063 („Logo, Favicon und App-Icon") lief über zwei Stunden.
Die Arbeit selbst dauerte Minuten; den Rest verbrachte der Lauf mit
Warten. Im Verlauf steht wörtlich:

> Ich warte auf den Deploy; die Benachrichtigung kommt, sobald aee0d81
> live ist.

Danach pollte er in einer Schleife, bis dev den Stand auslieferte — und
dafür musste erst der Deploy durch, der Mitdenkas Testsuite noch einmal
komplett laufen lässt (22 Minuten, siehe af-004).

Für ein Logo ist das unverhältnismäßig. Der Lauf hat sich selbst als
`LAUFZEITVERHALTEN: ja` eingestuft, weil ein Icon sichtbar ist — formal
richtig, praktisch sinnlos: Dass eine SVG-Datei am richtigen Ort liegt
und im Manifest steht, belegen Tests zuverlässiger als ein Blick auf die
laufende Seite.

# Funktion (Was)

Bei der Einstufung am Ende eines Laufs (req-059) gilt eine Ausnahme:
Ändert ein Paket ausschließlich die Darstellung — Bilder, Symbole,
Farben, Schriften, feste Texte —, ohne dass sich Verhalten, Abläufe oder
Daten ändern, dann ist `LAUFZEITVERHALTEN: nein` richtig. Das Paket ist
mit grünen Tests fertig und wartet nicht auf den Deploy.

Was bei einem solchen Paket geändert wurde, steht im Verlauf, damit die
Einstufung nachvollziehbar bleibt.

Bleibt der Lauf unsicher, gilt weiterhin `ja` — im Zweifel wird
nachgewiesen, nicht weggelassen.

# Abnahmekriterien

- [x] Gegeben ein Paket, das nur ein Logo, Favicon und App-Icon
      austauscht, wenn der Lauf es abschließt, dann stuft er es als
      `LAUFZEITVERHALTEN: nein` ein und wartet NICHT auf den Deploy.

- [x] Gegeben dasselbe Paket, wenn es fertig ist, dann liegt es in
      `done/` — nicht in `failed/`, und nicht erst nach einem
      dev-Nachweis.

- [x] Gegeben ein Paket, das eine Farbe ändert UND dabei eine Bedingung
      anpasst, wann die Farbe erscheint, wenn der Lauf es einstuft, dann
      ist das Ergebnis `LAUFZEITVERHALTEN: ja` — sobald Verhalten
      berührt ist, gilt die Ausnahme nicht.

- [x] Gegeben ein Paket, bei dem der Lauf nicht sicher entscheiden kann,
      ob nur die Darstellung betroffen ist, wenn er es einstuft, dann
      wählt er `ja`.

- [x] Gegeben ein Paket, das als reine Darstellungsänderung eingestuft
      wurde, wenn der Lauf endet, dann nennt der Verlauf, was geändert
      wurde und warum kein Nachweis nötig war.

- [x] Gegeben ein Paket, das eine neue Seite oder einen neuen Ablauf
      hinzufügt, wenn der Lauf es einstuft, dann bleibt es bei `ja` —
      auch wenn die Seite überwiegend aus Darstellung besteht.

# Nebenbedingungen

- Die Einstufung trifft weiterhin der Lauf selbst, nicht der Worker: Er
  weiß, was er geändert hat. Es kommt also keine Prüfung von
  Dateiendungen in appbaua dazu.
- req-059 bleibt im Übrigen unverändert: Alles, was Verhalten
  beschreibt, wird in dev nachgewiesen, und ohne Nachweis ist es nicht
  fertig.

# Nicht im Umfang

- Die Testsuite oder den Deploy beschleunigen. Das ist der eigentliche
  Flaschenhals (af-004, Kandidat 1: eine PGlite-Instanz je Worker statt
  je Testdatei) und gehört ins Repo Mitdenka.
- Den Nachweis für andere Paketarten lockern.
- Eine Liste erlaubter Dateitypen in appbaua pflegen.

---

## Umsetzung (07.12.2026, von Hand)

Die Einstufungs-Anweisung in `lib/claude-runner.ts` (`fileTaskPrompt`)
nennt reine Darstellung jetzt als Fall für `nein` — mit den drei Riegeln
aus den Kriterien: Verhalten berührt → `ja`, Zweifel → `ja`, neue Seite
oder neuer Ablauf → `ja`. Bei `nein` wegen Darstellung nennt der Lauf,
was er geändert hat.

Die Einstufung trifft weiterhin der Lauf, nicht appbaua: Es kam keine
Prüfung von Dateiendungen dazu.

Geprüft: `lib/claude-runner.test.ts`, 96 Tests grün, davon einer neu für
diese Kriterien.
