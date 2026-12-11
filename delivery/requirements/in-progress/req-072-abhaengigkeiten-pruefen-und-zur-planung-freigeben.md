---
id: req-072
title: Ein täglicher Task prüft die Abhängigkeiten und gibt zur Planung frei
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-11
---

# Ziel (Warum)

Der Erfassungs-Skill setzt `baut_auf` beim Schreiben eines Business
Requirements (req-071) — in dem Moment weiß er am besten, worauf eine
Anforderung aufbaut. Aber er hat diesen Moment nur einmal.

Kommen später neue Anforderungen dazu, kann sich das ändern: Schreibe ich
heute „Drink exportieren" und morgen „Drink-Varianten", muss das
Export-Requirement vielleicht nachziehen. Niemand bemerkt das, weil der
Skill längst fertig ist.

Dazu fehlt dem Planner (req-073) sein Eingang. Er nimmt Business
Requirements aus `planning/` — dort liegen die, deren Abhängigkeiten
geprüft sind. Diesen Ordner füllt heute nichts.

# Funktion (Was)

Ein neuer Task-Typ „Abhängigkeiten" läuft höchstens einmal am Tag je
Repo. Er sieht die Business Requirements in `ready/` durch, prüft ihre
`baut_auf`-Einträge gegen den aktuellen Bestand und verschiebt sie nach
`planning/`, wenn sie stimmen.

Dabei kann er `baut_auf` ergänzen: Fällt ihm auf, dass eine Anforderung
auf etwas aufbaut, das inzwischen dazugekommen ist, trägt er es nach.
Er entfernt nie etwas, was ich selbst gesetzt habe.

Er liest nicht alles im Volltext. Er liest eine Übersicht aus Kennung,
Titel und Schicht über alle Business Requirements und öffnet nur die
ganz, die er prüft.

Der Task ändert keinen Code und schreibt nur in Business-Requirement-
Dateien.

# Abnahmekriterien

- [x] Gegeben ein Business Requirement in `ready/` mit `baut_auf: []`,
      wenn der Task läuft, dann liegt es danach in `planning/`.

- [x] Gegeben eines mit `baut_auf: ["KAR-01"]`, wobei KAR-01 in `done/`
      oder `planning/` liegt, wenn der Task läuft, dann liegt es danach
      in `planning/`.

- [x] Gegeben eines mit `baut_auf: ["KAR-01"]`, wobei KAR-01 noch in
      `ready/` oder `draft/` liegt, wenn der Task läuft, dann bleibt es
      in `ready/` und der Verlauf nennt, worauf es wartet.

- [x] Gegeben eines mit `baut_auf: ["GIBTSNICHT-99"]`, wenn der Task
      läuft, dann bleibt es in `ready/`, der Verlauf nennt die unbekannte
      Kennung, und der Lauf bricht NICHT ab.

- [x] Gegeben eine Anforderung, die auf etwas inzwischen Dazugekommenes
      aufbaut, wenn der Task es erkennt, dann steht die Kennung danach
      in ihrem `baut_auf` und der Verlauf nennt die Ergänzung mit Grund.

- [x] Gegeben ich habe in `baut_auf` eine Kennung eingetragen, wenn der
      Task läuft, dann bleibt sie erhalten — er entfernt NIE einen
      Eintrag.

- [x] Gegeben ein Business Requirement ohne `baut_auf`-Feld (alter
      Bestand), wenn der Task läuft, dann prüft er es, trägt das Feld
      nach und nennt die Datei im Verlauf.

- [x] Gegeben der Task lief heute schon für ein Repo, wenn der Worker
      erneut durchgeht, dann läuft er für dieses Repo nicht wieder.

- [x] Gegeben 262 Business Requirements in `ready/`, wenn der Task
      läuft, dann bleibt der Lauf unter dreißig Minuten.

- [x] Gegeben `planning/` existiert im Ziel-Repo nicht, wenn der Task
      läuft, dann legt er den Ordner an, statt zu scheitern.

- [x] Gegeben der Task ist eingetragen, wenn ich die Tasks-Liste in der
      App öffne, dann kann ich ihn ein- und ausschalten wie die anderen.

- [x] Gegeben der Task ist ausgeschaltet, wenn der Worker läuft, dann
      entstehen Entwürfe weiter wie bisher über „Business Requirements"
      aus `ready/` — der alte Weg bleibt benutzbar.

- [ ] Gegeben `delivery/business-requirements/README.md`, wenn ich sie
      nach der Umsetzung lese, dann beschreibt sie alle sechs Ordner
      einschließlich `planning/` und wer sie jeweils füllt.

# Nebenbedingungen

- Eine Abhängigkeit gilt als erfüllt, wenn das Business Requirement, auf
  das `baut_auf` zeigt, in `planning/` oder `done/` liegt — also
  mindestens geplant ist. Dass es fertig gebaut ist, prüft niemand: Der
  Planner übergibt in Baureihenfolge, der Worker arbeitet sequenziell ab
  (req-073).
- Der Task ergänzt `baut_auf`, entfernt aber nie. Was ich gesetzt habe,
  bleibt — auch wenn er es für falsch hält. Dann steht sein Zweifel im
  Verlauf.
- Er hat ein eigenes Tempo wie „Business Requirements" (req-065): einmal
  am Tag reicht, weil sich der Bestand nicht häufiger ändert.

# Nicht im Umfang

- Abhängigkeiten über Repos hinweg.
- Lücken melden („es fehlt eine Grundlage, für die es kein Business
  Requirement gibt"). Der Task stellt fest, was fehlt, aber schlägt
  keine neuen Business Requirements vor — das ist ein eigenes Paket.
- Den Planner selbst (req-073).
- Die Schicht ändern. Sie kommt vom Skill (req-071) und bleibt.
