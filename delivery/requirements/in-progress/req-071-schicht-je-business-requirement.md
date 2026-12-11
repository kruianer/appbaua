---
id: req-071
title: Jedes Business Requirement nennt seine Schicht und worauf es aufbaut
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-11
---

# Ziel (Warum)

Der Worker arbeitet Business Requirements heute in Dateinamen-Reihenfolge
ab. Damit entstehen Requirements für Funktionen, deren Grundlage noch
fehlt — ein Export, bevor es das Objekt gibt, das exportiert wird.

Bei Ischenka ist genau das passiert: req-011 („Chat nennt die eigene
Bestellung") verlangte Karte, Bestellungen und Chat, als es davon nichts
gab. Der Nachweis in dev sagte: „Es gibt in dev weder Karte noch Drinks
noch Bewertungen." Drei Pakete (req-009 bis req-011) mussten von Hand
abgenommen werden, obwohl ihr Code vollständig war.

Was fehlt, ist eine Angabe, in welcher Reihenfolge etwas gebaut werden
muss. Eine spätere Abhängigkeitsanalyse braucht diese Angabe als
Vorfilter, und ein Planner braucht sie, um überhaupt sinnvoll zu
schneiden.

# Funktion (Was)

Jedes Business Requirement nennt in seinem Frontmatter eine Schicht:

| Schicht | Was dort hineingehört |
|---|---|
| `fundament` | Anmeldung, Mandanten, Datenhaltung, Betriebsfähigkeit — was vor allem anderen stehen muss |
| `stammdaten` | Was gepflegt wird, bevor der Betrieb läuft |
| `grundobjekt` | Die Kernobjekte der App und ihr Lebenszyklus: anlegen, ändern, löschen |
| `funktion` | Was eine bestehende Fähigkeit ergänzt: auswerten, filtern, exportieren, empfehlen |

Die Schicht ist eine Eigenschaft des Business Requirements **allein** —
sie lässt sich ohne Kenntnis der anderen entscheiden und veraltet nicht,
wenn neue dazukommen.

Dazu nennt jedes Business Requirement, worauf es aufbaut:

```yaml
id: "KAR-07"
schicht: funktion
baut_auf: ["KAR-01", "EVT-03"]
```

Der Skill `capture-business-requirements` setzt **beides** beim
Erfassen: Er schlägt die Schicht vor und fragt nach, wenn sie nicht
eindeutig ist, und er fragt, worauf die Anforderung aufbaut — in dem
Moment weiß er es am besten, weil er gerade darüber redet. Beim
Aufteilen eines Sammeldokuments trägt er beides für jede entstehende
Datei ein.

`baut_auf` ist damit von Anfang an gesetzt, nicht erst später
hergeleitet. Ein künftiger, täglicher Task zieht es nur noch nach, wenn
neue Anforderungen dazukommen — er ist nicht die erste Quelle (siehe
"Nicht im Umfang").

Der Worker nimmt Business Requirements aus `ready/` in der Reihenfolge
der Schichten: zuerst `fundament`, dann `stammdaten`, dann
`grundobjekt`, dann `funktion`. Innerhalb einer Schicht bleibt es beim
Dateinamen.

# Abnahmekriterien

- [x] Gegeben `ready/` enthält ein Business Requirement mit
      `schicht: funktion` und eines mit `schicht: fundament`, wenn der
      Worker den Task „Business Requirements" ausführt, dann verarbeitet
      er zuerst das mit `fundament` — unabhängig vom Dateinamen.

- [x] Gegeben zwei Business Requirements derselben Schicht, wenn der
      Worker sie verarbeitet, dann in der Reihenfolge ihrer Dateinamen
      wie bisher.

- [x] Gegeben ein Business Requirement ohne Feld `schicht`, wenn der
      Worker läuft, dann verarbeitet er es trotzdem — zuletzt, nach
      allen mit Schicht, und der Verlauf nennt die Datei.

- [x] Gegeben ein Business Requirement mit einem unbekannten Wert in
      `schicht` (z.B. `irgendwas`), wenn der Worker läuft, dann
      behandelt er es wie eines ohne Schicht und nennt den Wert im
      Verlauf — der Lauf bricht NICHT ab.

- [x] Gegeben ich beschreibe im Skill eine Anforderung zum Anmelden,
      wenn der Skill sie ablegt, dann steht `schicht: fundament` im
      Frontmatter.

- [x] Gegeben ich beschreibe eine Anforderung, deren Schicht nicht
      eindeutig ist, wenn der Skill sie ablegen will, dann fragt er mich
      vorher und schlägt eine Schicht mit Begründung vor.

- [x] Gegeben ich beschreibe eine Anforderung, die auf einer anderen
      aufbaut, wenn der Skill sie ablegt, dann steht deren Kennung in
      `baut_auf` — und zwar die Kennung, nicht eine Umschreibung.

- [x] Gegeben eine Anforderung baut auf nichts auf (etwa die erste des
      Fundaments), wenn der Skill sie ablegt, dann steht `baut_auf: []`
      — das Feld fehlt NICHT, damit "noch nicht gefragt" und "hängt von
      nichts ab" unterscheidbar bleiben.

- [x] Gegeben ich nenne in `baut_auf` eine Kennung, die es nicht gibt,
      wenn der Skill ablegt, dann sagt er mir das und legt erst ab,
      wenn die Kennung stimmt oder ich sie entferne.

- [x] Gegeben ein Sammeldokument wird aufgeteilt, wenn die Dateien
      entstehen, dann hat jede eine Schicht — keine bleibt leer.

- [ ] Gegeben Ischenkas 262 vorhandene Business Requirements, wenn ich
      den Skill zum Nachtragen auffordere, dann erhält jede Datei eine
      Schicht und ein `baut_auf`, und ihr Text bleibt im Übrigen
      unverändert.

- [ ] Gegeben die Schichten sind nachgetragen, wenn ich die Verteilung
      ansehe, dann steht in jeder der vier Schichten mindestens ein
      Business Requirement — nicht alles in einer.

# Nebenbedingungen

- Die Schicht ordnet grob, `baut_auf` genau. Dass „Drink exportieren"
  das Anlegen eines Drinks braucht, sagt die Schicht nicht — beide wären
  `funktion` bzw. `grundobjekt`. Erst `baut_auf` nennt es.
- Der Worker sortiert in diesem Paket nur nach Schicht. `baut_auf` wird
  gesetzt und gepflegt, aber noch nicht zum Sortieren verwendet — das
  tut der Planner.
- Business Requirements in `done/` werden nicht angefasst. Die Schicht
  wirkt nur auf das, was noch wartet.
- Sammeldokumente ohne Einzeldateien (Landhus) bleiben lesbar; sie haben
  keine Schicht und werden wie bisher in Dokumentreihenfolge
  verarbeitet.
- Das Tempo bleibt wie in req-065 eingestellt.

# Nicht im Umfang

- Der **tägliche Abhängigkeits-Task**, der `baut_auf` nachzieht, wenn
  neue Anforderungen die Abhängigkeiten bestehender ändern. Er ist ein
  eigener Task-Typ und ein eigenes Paket. Dieses Paket sorgt dafür, dass
  `baut_auf` von Anfang an gesetzt ist — der Task passt es später nur
  noch an.
- Das Sortieren nach `baut_auf`. Hier wird es erfasst, nicht benutzt.
- Der Planner, Release-Pakete, Functional Requirements.
- Die Reihenfolge der fertigen Requirements in
  `delivery/requirements/ready/`. Dieses Paket ordnet nur, in welcher
  Folge aus Business Requirements Entwürfe entstehen.
- Eine Schicht für Bugs oder für von Hand geschriebene Requirements.
