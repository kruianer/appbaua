---
id: req-073
title: Der Planner übergibt die nächsten Business Requirements in Baureihenfolge
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-11
---

# Ziel (Warum)

Heute entsteht aus jedem Business Requirement ein Entwurf, der einzeln
auf meine Freigabe wartet. Bei Ischenka liegen dadurch 132 Entwürfe in
`draft/`, die niemand freigegeben hat, während 127 schon gebaut sind.

Ich will nicht jeden Entwurf einzeln freigeben, sondern dass der Worker
selbst eine sinnvolle Menge wählt — solche, deren Grundlage steht — und
sie in der richtigen Reihenfolge an die Umsetzung gibt.

Bei Ischenka ist das Gegenteil passiert: req-011 („Chat nennt die eigene
Bestellung") entstand, als es weder Karte noch Bestellungen noch Chat
gab. Der Nachweis sagte: „Es gibt in dev weder Karte noch Drinks noch
Bewertungen."

# Funktion (Was)

Ein neuer Task-Typ „Planer" nimmt Business Requirements aus `planning/`
— dort legt sie der Abhängigkeits-Task ab, nachdem er `baut_auf` geprüft
hat (req-072) — und übergibt sie
dem Worker: Er erzeugt je Business Requirement ein Functional
Requirement in `delivery/requirements/ready/` und legt das Business
Requirement nach `done/`.

**Die Reihenfolge der Übergabe ist der Kern.** Der Planer übergibt eine
Voraussetzung immer vor dem, was darauf aufbaut. Weil der Worker seine
Warteschlange der Reihe nach abarbeitet, ist die Grundlage gebaut, bevor
das Abhängige beginnt. Der Planer muss deshalb nicht prüfen, ob ein
Requirement schon fertig gebaut ist.

**Das Vorzugslimit bremst ihn.** Der Planer ist schneller als der
Worker. Liegen mehr als N Requirements unbearbeitet in `ready/`, übergibt
er nichts weiter und wartet, bis der Worker aufgeholt hat.

Der Planer liest nicht alle Business Requirements im Volltext. Er liest
eine Übersicht aus Kennung, Titel, Schicht und `baut_auf` und öffnet nur
die Kandidaten ganz.

# Abnahmekriterien

- [x] Gegeben `planning/` enthält „Drink anlegen" und „Drink
      exportieren", wobei exportieren per `baut_auf` auf anlegen zeigt,
      wenn der Planer läuft, dann liegt das Functional Requirement zu
      „anlegen" in `ready/` mit einer niedrigeren Nummer als das zu
      „exportieren".

- [x] Gegeben dasselbe, wenn der Worker danach arbeitet, dann baut er
      „anlegen" vollständig, bevor er „exportieren" beginnt.

- [x] Gegeben `planning/` enthält zwanzig Business Requirements und das
      Vorzugslimit ist 5, wenn der Planer läuft, dann liegen danach
      höchstens 5 unbearbeitete Requirements in `ready/`.

- [x] Gegeben `ready/` der Requirements enthält schon 5 unbearbeitete
      Einträge und das Limit ist 5, wenn der Planer läuft, dann übergibt
      er NICHTS und der Verlauf sagt, dass er auf den Worker wartet.

- [x] Gegeben die Abhängigkeiten zeigen im Kreis (A baut auf B, B auf
      A), wenn der Planer läuft, dann übergibt er keines von beiden,
      nennt den Kreis im Verlauf und arbeitet mit den übrigen weiter —
      der Lauf bricht NICHT ab.

- [x] Gegeben ein Business Requirement in `planning/`, dessen `baut_auf`
      auf eines zeigt, das noch in `ready/` oder `draft/` liegt, wenn
      der Planer läuft, dann übergibt er es NICHT — die Grundlage ist
      noch nicht einmal geplant.

- [x] Gegeben ein Business Requirement, dessen Functional Requirement
      nicht erzeugt werden konnte, wenn der Lauf endet, dann liegt es in
      `failed/` und der Verlauf nennt den Grund.

- [x] Gegeben 262 Business Requirements in `planning/`, wenn der Planer
      läuft, dann liest er den Volltext von höchstens zwanzig Dateien —
      nachprüfbar daran, dass der Lauf unter zwanzig Minuten bleibt.

- [x] Gegeben der Planer hat übergeben, wenn ich den Verlauf lese, dann
      steht dort, welche Business Requirements übergeben wurden, in
      welcher Reihenfolge und warum diese.

- [x] Gegeben ein Business Requirement ohne `baut_auf`-Feld (alter
      Bestand), wenn der Planer läuft, dann behandelt er es als „hängt
      von nichts ab" und nennt die Datei im Verlauf.

- [ ] Gegeben der Planer ist als Task-Typ eingetragen, wenn ich die
      Tasks-Liste in der App öffne, dann kann ich ihn ein- und
      ausschalten wie die anderen.

- [ ] Gegeben der Planer ist ausgeschaltet, wenn der Worker läuft, dann
      entstehen Entwürfe weiter wie bisher über den Task „Business
      Requirements" — der alte Weg bleibt benutzbar.

# Nebenbedingungen

- Der Planer übergibt, ohne mich zu fragen. Das ist der Zweck. Meine
  Leine ist das Vorzugslimit, nicht die Einzelfreigabe.
- Das Vorzugslimit ist in den Einstellungen setzbar, für alle Repos
  gemeinsam wie das Tempo (req-065). Startwert: 5.
- Der Planer ändert keinen Code und baut nichts. Er wählt, erzeugt
  Functional Requirements und übergibt.
- Die Functional Requirements entstehen inhaltlich wie die heutigen
  Entwürfe (req-060): mit Abnahmekriterien, Annahmen sichtbar, Herkunft
  im Frontmatter.
- Der Worker arbeitet seine Warteschlange innerhalb eines Repos
  sequenziell ab. Darauf beruht die Annahme, dass die Reihenfolge der
  Übergabe die Baureihenfolge ist. Ändert sich das, muss diese
  Anforderung neu bewertet werden.

# Nicht im Umfang

- Release-Pakete im Sinne des Zielbilds: gemeinsames Bauen, ein Deploy
  je Paket, gemeinsamer Nachweis. Hier wird übergeben; der Worker
  arbeitet die Requirements danach einzeln ab wie heute.
- Der Ordner `planning/` selbst und der tägliche Task, der Business
  Requirements von `ready/` dorthin bewegt, nachdem er `baut_auf`
  geprüft hat. Das ist req-072, das vorangehende Paket.
- Prüfen, ob die Voraussetzung wirklich fertig gebaut ist. Die
  Reihenfolge der Übergabe plus die sequenzielle Abarbeitung schließen
  den Konflikt aus; das Vorzugslimit begrenzt, wie weit der Planer
  vorausläuft.
- Lücken melden („es fehlt eine Grundlage, für die es kein Business
  Requirement gibt"). Sinnvoll, aber ein eigenes Paket.

# Offen — vor der Umsetzung zu entscheiden

- **Qualität der 132 Entwürfe in Ischenkas `draft/`.** Sie hat niemand
  geprüft. Übergibt der Planer künftig autonom, baut er auf einer
  Qualität, die unbekannt ist. Vor dem ersten autonomen Lauf sollten
  zehn davon durchgesehen werden.
