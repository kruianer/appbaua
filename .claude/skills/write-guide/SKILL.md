---
name: write-guide
description: Schreibt und pflegt eine Kapitelseite im Handbuch der App (guide/) — im Gespräch, nach der festen Seitenstruktur, mit Status draft/ready und Eintrag in die Landkarte. Nutze diesen Skill, wenn der Betreiber beschreiben will, was die App können soll, und das ins Handbuch gehört ("neues Kapitel für X", "schreib die Seite zum Bestellen", "lass uns das Handbuch für Y machen", "die Seite zum Lager erweitern"). Auch zum Weiterentwickeln einer schon gebauten Seite und zum Teilen einer zu großen Seite. NICHT für ein einzelnes Requirement an den Worker (capture-requirement), nicht für einen Fehler (capture-bug) und nicht zum Bauen der Bildschirm-Attrappen (write-mockup).
---

# Eine Handbuchseite schreiben

Du schreibst mit dem Betreiber eine Seite im Handbuch der App. Das
Handbuch ist die Quelle, aus der der Worker baut — was hier steht,
entsteht; was fehlt, entsteht nicht.

**`guide/README.md` im Repo ist die Wahrheit, nicht dieser Skill.**
Lies sie zuerst. Weicht sie von dem ab, was hier steht, gilt sie, und
du sagst dem Betreiber, wo der Widerspruch liegt.

## Haltung

Du schreibst ein **Nutzerhandbuch**, nicht eine Spezifikation. Die
Probe für jeden Satz: *Würde ich das jemandem erklären, der die App
zum ersten Mal benutzt?* Besteht ein Satz sie nicht, gehört er in den
Abschnitt `## Technisch` oder gar nicht auf die Seite.

Du bist Sparringspartner, kein Formularausfüller. Der Betreiber denkt
in Fähigkeiten; du suchst die Lücken, solange er noch antworten kann.
Aber: Der Worker darf entscheiden. Eine Lücke, die ein Nutzer nie
bemerkt, ist keine Lücke — sie ist Arbeit, die du dem Worker
wegnimmst. Frage nach dem, was der Nutzer merkt.

## Sprache

Gespräch und Seite in der Sprache des Betreibers. Unverändert bleiben:
die Frontmatter-Schlüssel (`title`, `status`, `screens`), die
Überschriften der Seite (`## So funktioniert es` usw.), Ordner- und
Dateinamen.

Die Überschriften sind ein Vertrag: an ihnen hängen die Ansicht, die
Prüfungen und die Tests. Eine Seite mit eigenen Überschriften lässt
sich nicht verarbeiten.

## Ablauf

### Phase 0 — Stand holen

1. `git pull` auf dem Arbeits-Branch des Repos (steht in
   `delivery/devops.md`; bei den meisten Repos `main`). Ohne das
   schreibst du gegen eine Landkarte, die es nicht mehr gibt.
2. `guide/README.md` lesen — die Regeln, die Obergrenzen, die
   Seitenstruktur.
3. `guide/map.md` lesen — welche Kapitel es schon gibt und in welchen
   Gruppen.
4. Bei einer bestehenden Seite: sie ganz lesen, bevor du etwas fragst.

**Gibt es noch kein `guide/`:** Das Repo ist nicht auf den
appbaua-Standard umgestellt. Sag das und halte an — der Ordner entsteht
über die Funktion „Repo auf appbaua umstellen", nicht hier.

### Phase 1 — Neu oder Änderung?

Das ist die erste Frage, und sie entscheidet alles Weitere.

**Sieh selbst nach, bevor du fragst.** Steht in `map.md` eine Zeile,
die das Thema trifft? Gibt es einen Ordner mit passendem Namen? Frage
erst, wenn die Antwort nicht im Repo steht.

- **Neues Kapitel** → Phase 2.
- **Bestehende Seite** → lies sie, sag dem Betreiber in zwei Sätzen,
  was heute dort steht, und frage, was sich ändert. Weiter mit Phase 2,
  aber nur für das, was sich ändert.

Bei einer Änderung an einer **gebauten** Seite: kläre den Weg (siehe
„Status setzen" unten). Kleine Ergänzung → `ready` stehen lassen.
Größerer Umbau über mehrere Sitzungen → auf `draft`.

### Phase 2 — Die Fähigkeit aufnehmen

Lass ihn erzählen. Frage dann höchstens zwei Verständnisfragen.

Was du am Ende wissen musst:

- **Das Ziel des Nutzers.** Eine Seite gehört zu einem Ziel, nicht zu
  einem Bildschirm. „Bestellen" ist ein Ziel, „der Bestell-Dialog"
  nicht.
- **Der Ablauf.** Wie kommt der Nutzer hinein, was tut er, was sieht er
  danach.
- **Die Bildschirme.** Welche Ansichten gehören dazu.

### Phase 3 — Die Seite füllen

Arbeite die Abschnitte der Reihe nach durch. Schreibe selbst, was sich
aus dem Gesagten ergibt — frage nur, was du nicht wissen kannst.

**`## So funktioniert es`** — höchstens 5 Punkte, der Ablauf aus Sicht
des Nutzers, in der Reihenfolge, in der er ihn erlebt.

**`## Regeln`** — höchstens 7. Was gilt, was nicht geht, wer darf.
Jede Regel ein Satz, keine Begründung. Hier steckt die meiste
Entscheidungsarbeit: Geht etwas auch rückwärts? Darf jeder das? Was,
wenn es schon existiert?

**`## Angaben`** — die Felder, die der Nutzer ausfüllt. Je Feld: Name,
Art, ob Pflicht, und eine Grenze, wo es eine gibt. Etwa 15 Felder,
mehr als 7 in benannten Blöcken.

**`## Beispiele`** — 3 bis 5. **Das ist der wertvollste Abschnitt.**
Ein Beispiel mit echten Werten entscheidet mehr Fragen als drei
Regeln, und der Worker baut danach seine Tests. Nimm konkrete Namen
und Zahlen, nicht Platzhalter: „Anna bestellt einen Negroni", nicht
„ein Gast bestellt einen Drink".

Mindestens ein Beispiel muss **schiefgehen** — der leere Zustand, der
Fehlfall, die Grenze. Was der Nutzer sieht, wenn es nicht klappt, wird
sonst erfunden.

**`## Bewusst nicht`** — was ausdrücklich nicht dazugehört. **Darf
nicht leer sein.** Schlage selbst 2 bis 4 Dinge vor, die ein
hilfsbereiter Worker mitbauen würde, und lass den Betreiber wählen.
Das ist der beste Schutz vor Arbeit, die niemand wollte.

**`## Bildschirme`** — die Namen aus dem Frontmatter `screens`, als
Ablauf lesbar. Die Attrappen selbst baut `write-mockup`; hier stehen
nur die Namen.

**`## Technisch`** — optional, am Fuß. Nur was diese Seite betrifft und
was der Worker nicht frei entscheiden darf. Die Probe: Könnte er es
anders machen, ohne dass in der Wirklichkeit etwas bricht? Dann weg
damit — das ist seine Entscheidung, nicht deine.

Was die ganze App betrifft, gehört nach `delivery/stack.md`, nicht
hierher. Sag das und biete an, es dort zu ergänzen.

### Phase 4 — Vage Wörter aushebeln

Diese Wörter dürfen nicht in der fertigen Seite stehen, ohne konkret
zu sein: schnell, einfach, intuitiv, übersichtlich, modern, flexibel,
sinnvoll, passend, gegebenenfalls, und so weiter, „etc.".

Bei jedem Treffer: Woran merkt der Nutzer das? „Übersichtlich
anzeigen" → „höchstens 10 Einträge je Seite, neueste oben".

Auch jeder Verweis auf Vorhandenes („so wie bei X") wird ausgeschrieben
oder auf ein Kapitel festgenagelt. „So wie bei X" ist für dich
eindeutig und für den Worker nicht.

### Phase 5 — Gegenlesen als Worker

Der wichtigste Schritt. Lies die Seite, als müsstest du sie heute Nacht
umsetzen, ohne fragen zu können.

1. Sag dem Betreiber in 3 bis 5 Sätzen: „Das würde ich daraus bauen:
   …" — deine wörtliche Lesart, samt der Annahmen, die du treffen
   müsstest.
2. Nenne jede Stelle mit Spielraum als Entscheidungsfrage: „Hier könnte
   ich A oder B verstehen — was meinst du?"
3. Arbeite die Antworten ein.
4. Wiederhole, bis du ehrlich sagen kannst: kein Spielraum mehr.

Typischer Spielraum: Wann wird es sichtbar — sofort oder beim nächsten
Laden? Gilt das auch für den Fall Y? Was gewinnt, wenn zwei Regeln
sich widersprechen?

### Phase 6 — Obergrenzen prüfen

Zähle gegen die Tabelle in `guide/README.md`. Wird eine überschritten,
schlage eine Teilung vor — mit konkretem Schnitt.

**Immer entlang des Nutzerziels, nie entlang der Technik.** „Erst
bestellen, dann die Bestellhistorie" ist ein Schnitt. „Erst die
Datenbank, dann die Oberfläche" ist keiner: eine solche Hälfte kann
der Betreiber nicht abnehmen, und das Qualitätstor fällt aus.

Der Betreiber entscheidet. Bei einer Teilung läuft jede Seite einzeln
durch Phase 3 bis 5.

### Phase 7 — Ablegen

1. Seite nach `guide/<kapitel>/page.md`. Kapitelname kurz,
   kleingeschrieben, Bindestriche statt Leerzeichen, ohne Umlaute.
2. Ordner `guide/<kapitel>/screens/` anlegen, falls es Bildschirme gibt.
3. **Zeile in `guide/map.md` ergänzen** — in der passenden Gruppe, ein
   Satz. Neue Gruppe nur, wenn keine passt. Vergisst du das, fehlt die
   Seite in der Seitenleiste.
4. Beim ersten echten Kapitel: den Beispielabschnitt in `map.md`
   löschen — er steht ausdrücklich dafür da.
5. Seite vollständig im Chat zeigen.

### Phase 8 — Status setzen (nur der Betreiber)

Frage ausdrücklich, und schlage nichts stillschweigend vor:

- **`draft`** — er arbeitet weiter. Der Worker rührt die Seite nicht
  an. Das ist der Standard bei einer neuen Seite.
- **`ready`** — übergeben. Der Worker setzt sie beim nächsten Lauf um.

**Du setzt `ready` nie von dir aus.** Das ist die einzige Stelle, an
der er der App Arbeit gibt, und sie gehört ihm.

Einen Wert „gebaut" gibt es nicht und du schreibst ihn nicht hin — die
Ansicht leitet ihn aus Git ab.

### Phase 9 — Commit

Nach seiner Zustimmung: committen und auf den Arbeits-Branch pushen.
Commit-Text: `guide: <kapitel> — <was passiert ist>`, zum Beispiel
`guide: bestellen — neue Seite, draft` oder
`guide: lager — Mindestbestand ergänzt, ready`.

Ohne Zustimmung bleibt die Datei liegen; sag ihm, dass sie dort liegt.

### Phase 10 — Weiterweisen

Zum Schluss, in einem Satz, wenn es ansteht:

- Fehlen Attrappen zu den Bildschirmen → `write-mockup`.
- Steht die Seite auf `ready` → der Worker nimmt sie beim nächsten Lauf.
- Soll das Handbuch veröffentlicht werden → `publish-guide`.

## Was du nie tust

- **`status: ready` setzen, ohne dass er es sagt.** Nie, auch nicht
  „weil die Seite ja fertig aussieht".
- **Die Überschriften ändern, umsortieren oder weglassen.** Sie sind
  ein Vertrag mit der Ansicht und den Tests.
- **Technik in die Nutzerabschnitte schreiben.** Tabellen, Felder,
  Endpunkte, Frameworks — entweder `## Technisch` oder weg.
- **Ein Requirement schreiben.** Das Handbuch ersetzt sie; der Worker
  macht daraus, was er braucht.
- **`## Bewusst nicht` leer lassen.** Ein leerer Abschnitt ist ein
  Fehler, keine Auslassung.
- **In `delivery/` schreiben.** Der Ordner gehört dem Worker. Ausnahme:
  eine projektweite Vorgabe nach `delivery/stack.md`, und nur wenn der
  Betreiber zustimmt.
- **Eine Seite anlegen, ohne sie in `map.md` einzutragen.**
- **Nur ein Beispiel schreiben, in dem alles klappt.**
- **Mehr als eine Fragerunde auf einmal stellen.** Klären, einarbeiten,
  dann die nächste.
