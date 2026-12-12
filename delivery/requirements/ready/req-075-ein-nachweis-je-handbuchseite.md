---
id: req-075
title: Ein Nachweis in dev je Handbuchseite statt je Requirement
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-11
---

# Ziel (Warum)

Nach req-074 deployt der Worker eine ganze Handbuchseite gemeinsam —
aber nur die Requirements, die keinen Nachweis in dev brauchen. Eines
mit `LAUFZEITVERHALTEN: ja` löst weiter seinen eigenen Deploy aus, weil
der Nachweis einen ausgelieferten Stand braucht.

Damit bleibt der Großteil der Zeit liegen, denn gerade die Requirements
mit sichtbarem Verhalten sind der Normalfall. Und der Nachweis ist
ohnehin die teuerste Stelle: in 48 Stunden waren **35 von 35
Fehlschlägen** Nachweis-Fehler, keiner ein Testfehler (af-005).

Ich will, dass der Nachweis einmal je Seite läuft — und dass er die
Seite als Ganzes durchspielt, statt jedes Requirement für sich. Die
Beispiele im Handbuch beschreiben genau das: einen Ablauf aus Sicht des
Nutzers.

# Funktion (Was)

Ein Requirement mit `LAUFZEITVERHALTEN: ja` löst keinen eigenen Deploy
mehr aus. Es wartet auf seine Handbuchseite wie jedes andere.

Ist die Seite deployt und dev liefert den Stand aus, weist der Worker in
EINEM Lauf alle Requirements der Seite nach, die einen Nachweis
brauchen. Dabei nutzt er die Beispiele der Handbuchseite als Ablauf:
Was dort als Beispiel steht, spielt er durch.

Was festgestellt wurde, steht je Requirement im Verlauf — ohne
Zugangsschlüssel und Passwörter, wie bisher.

Scheitert der Nachweis für ein einzelnes Requirement, betrifft das nur
dieses: es geht nach `failed/`, die übrigen der Seite gelten als fertig.

Antwortet dev überhaupt nicht oder liefert es den Stand der Seite nicht
aus, gilt das für alle Requirements der Seite, die einen Nachweis
brauchen — sie sind nicht fertig.

# Abnahmekriterien

- [ ] Gegeben req-201 trägt `guide: bestellen` und
      `LAUFZEITVERHALTEN: ja`, wenn der Worker es fertigstellt, dann
      löst er KEINEN eigenen Deploy aus.

- [ ] Gegeben die Seite "bestellen" besteht aus req-201, req-202 und
      req-203, alle mit `LAUFZEITVERHALTEN: ja`, wenn der Deploy durch
      ist und dev den Stand ausliefert, dann weist der Worker in EINEM
      Nachweis-Lauf alle drei nach.

- [ ] Gegeben dasselbe, wenn der Lauf endet, dann nennt der Verlauf je
      Requirement einzeln, was festgestellt wurde.

- [ ] Gegeben dasselbe und `guide/bestellen/page.md` hat drei Einträge
      unter `## Beispiele`, wenn der Nachweis-Lauf läuft, dann spielt er
      diese drei Beispiele durch.

- [ ] Gegeben dasselbe und der Nachweis für req-202 misslingt, wenn der
      Lauf endet, dann liegt req-202 in `failed/` und req-201 und
      req-203 in `done/`.

- [ ] Gegeben die Seite besteht aus req-201 bis req-203, wobei nur
      req-202 `LAUFZEITVERHALTEN: ja` hat, wenn der Deploy durch ist,
      dann prüft der Nachweis-Lauf NUR req-202.

- [ ] Gegeben eine deployte Seite und dev antwortet nicht, wenn der
      Worker aufgibt, dann liegen alle Requirements der Seite mit
      `LAUFZEITVERHALTEN: ja` in `failed/` und der Verlauf nennt dev als
      Grund.

- [ ] Gegeben eine deployte Seite und der Nachweis scheitert NUR am
      fehlenden Zugang („ohne Zugang"), wenn der Lauf endet, dann liegt
      KEIN Requirement der Seite in `failed/`.

- [ ] Gegeben ein Requirement OHNE Feld `guide:` mit
      `LAUFZEITVERHALTEN: ja`, wenn der Worker es fertigstellt, dann
      wird es einzeln nachgewiesen wie heute.

# Constraints

- Die .md der Requirements müssen bis zum Nachweis in `in-progress/`
  liegen — sonst gilt eine Seite als fertig, bevor sie nachgewiesen ist
  (`lib/execute-step.ts:1268`). Das gilt jetzt für alle Dateien einer
  Seite gleichzeitig, nicht für eine.

- Der Nachweis läuft ausschließlich gegen dev, nie gegen prod
  (`delivery/devops.md`).

- Über `/api/version` erfährt der Worker, ob dev seinen Stand
  ausliefert. Bei einer Seite ist „sein Stand" der Commit des
  Sammel-Deploys, nicht der des einzelnen Requirements.

- Die Beispiele einer Handbuchseite stehen unter `## Beispiele` und sind
  3 bis 5 (`guide/README.md`). Sie sind aus Sicht des Nutzers
  geschrieben, nicht als Testskript — der Worker muss daraus einen
  Ablauf machen.

- `LAUFZEITVERHALTEN: Worker` bleibt wie in bug-054: In dev läuft kein
  Worker, das Requirement landet ohne Nachweis in `done/`.

# Out of Scope

- Die 15-Minuten-Wartezeit des Nachweises gegen 23–38-Minuten-Deploys
  (af-005 Kandidat 1, `COMMIT_ATTEMPTS` in `lib/dev-proof.ts`). Sie
  trifft nach diesem Paket nur noch einmal je Seite statt einmal je
  Requirement — das Problem selbst bleibt und ist ein eigenes Paket.

- Die Sätze unter `## Immer gilt` bei jedem Lauf wieder prüfen. In
  req-077 werden sie zu Abnahmekriterien; eine Dauerprüfung ist eine
  eigene Arbeit.

- Den Nachweis vom „fertig" entkoppeln (af-005 Kandidat 3). Er
  entscheidet weiter.

- Prod.
