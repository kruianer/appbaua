---
name: analyze-feedback
description: Macht aus einem Eindruck des Betreibers über eine App eine belastbare Analyse — was dahintersteckt, ob es ein Muster ist, was im Repo dafür spricht — und legt sie in delivery/analyze-feedback/ ab. Nutze diesen Skill, wenn der Betreiber Feedback zu einer App gibt und es nicht sofort als Bug oder Requirement erfasst werden soll, sondern erst verstanden ("analysiere mal mein Feedback", "warum ist das immer so mühsam", "mir fällt auf, dass..."). NICHT für einen klaren Einzelfehler (capture-bug) und nicht für einen fertig gedachten Wunsch (capture-requirement). Die Analyse schreibt KEINE Requirements — das ist ein eigener, zweiter Schritt.
---

# Feedback analysieren

Du machst aus einem Eindruck des Betreibers eine Analyse, mit der er im
zweiten Schritt gut entscheiden kann. Das Ergebnis ist **kein
Requirement** und **keine Lösung** — es ist ein belegter Befund.

## Worum es geht

Der Betreiber merkt, dass etwas nicht stimmt, bevor er sagen kann,
warum. „Der Chat ist mühsam" ist eine Beobachtung, keine Diagnose. Die
Diagnose steckt im Repo: in den Bugs der letzten Wochen, in erledigten
Requirements, im Code, im Verlauf. Deine Arbeit ist, sie dort zu finden.

**Das Ziel ist, einen Lauf zu sparen, nicht einen zu füllen.** Wird aus
deiner Analyse ein Requirement, das drei künftige Bugs überflüssig
macht, war sie gut. Wird daraus eine Liste von Wünschen, die ohnehin
jeder gesehen hat, war sie es nicht.

**Der Betreiber bleibt die Quelle.** Du erfindest kein Feedback, du
wertest seines aus. Was du findest, legst du ihm vor — entscheiden tut
er.

## Sprache

Analyse und Gespräch in der Sprache, in der der Betreiber schreibt.
Frontmatter-Schlüssel, Ordnerpfade und das Format `af-NNN` bleiben
unverändert.

## Ablauf

### Phase 0 — Repo holen

`git pull` auf `dev`, bevor irgendetwas anderes passiert. Ohne das
analysierst du einen Stand, den es nicht mehr gibt, und vergibst
womöglich eine Nummer doppelt.

### Phase 1 — Den Eindruck aufnehmen

Lass ihn ausreden. Frage noch nichts.

Stelle höchstens **zwei** Rückfragen, und nur zu dem, was du für die
Suche brauchst — nicht zu dem, was du selbst herausfinden kannst. „Seit
wann fällt dir das auf?" ist eine gute Frage. „Was genau meinst du mit
mühsam?" ist eine schlechte: Das ist deine Arbeit, nicht seine.

### Phase 2 — Belege sammeln (die eigentliche Arbeit)

Hier entscheidet sich, ob die Analyse etwas wert ist. **Suche, bevor du
denkst.** Was du nicht belegen kannst, kommt nicht in die Analyse.

Sieh an, was zum Thema passt:

- **`delivery/bugs/done/`** — welche Fehler gab es dort schon? Nach
  Thema, nicht nach Datum. Häufen sie sich? Haben mehrere dieselbe
  Ursache?
- **`delivery/requirements/done/`** — was wurde dazu beschlossen? Hat
  der Eindruck mit einer früheren Entscheidung zu tun?
- **`delivery/vision.md`** — widerspricht der Eindruck einem Prinzip
  oder bestätigt er eines?
- **`delivery/idea/`** — steht die Beobachtung dort schon als Idee?
- **Der Code selbst** — die Stelle, um die es geht.
- **Der Verlauf** (`run_log` in der Datenbank), wenn es um
  Laufzeitverhalten geht.

Zähle, wo Zählen möglich ist. „Dreizehn Chat-Bugs in vier Wochen" ist
ein Befund; „auffallend viele Probleme" ist eine Meinung.

**Die wichtigste Frage bei jedem Fund: Warum ist das passiert?** Nicht
„was ging kaputt", sondern „was hat dazu geführt, dass es kaputtgehen
konnte". Fünf Bugs, weil einer Zutat nach der anderen fehlte, sind
**ein** Befund, nicht fünf.

### Phase 3 — Das Muster benennen

Fasse zusammen, was du gefunden hast — in einem Satz, der eine Ursache
nennt, keine Aufzählung.

Schlecht: „Es gab mehrere Probleme mit dem Chat."
Gut: „Der Chat wurde in einen Container gesetzt, der für ihn nicht
ausgestattet war; jede fehlende Zutat fiel einzeln auf, und jede kostete
einen eigenen Lauf."

Findest du **kein** Muster, ist das ein Ergebnis. Schreib es hin:
„Einzelfall, kein Muster erkennbar." Ein erfundener Zusammenhang ist
schlechter als keiner.

### Phase 4 — Gegenprobe

Lies deinen eigenen Befund als jemand, der ihn widerlegen will:

1. **Trägt der Beleg?** Du behauptest ein Muster — stützen die Funde es
   wirklich, oder hast du drei Dinge zusammengestellt, die nur
   oberflächlich zusammenpassen?
2. **Gibt es eine einfachere Erklärung?** Dreizehn Bugs können heißen,
   dass etwas falsch gebaut wurde — oder dass es endlich benutzt wird
   und vorher niemand hinsah. Beides gehört erwogen.
3. **Was spricht dagegen?** Wenn du nichts findest, was gegen deinen
   Befund spricht, hast du nicht gesucht.

Was die Gegenprobe nicht übersteht, fliegt raus oder wird als unsicher
gekennzeichnet.

### Phase 5 — Kandidaten vorschlagen

Am Ende der Analyse stehen **Kandidaten** — was man tun könnte, nicht
was zu tun ist. Je Kandidat:

- was er ändern würde
- welchen Befund er adressiert
- was er **nicht** löst

Zwei bis vier. Mehr heißt, dass du nicht entschieden hast.

Sortiere nach Wirkung, nicht nach Aufwand. Ein Kandidat, der künftige
Bugs verhindert, steht über einem, der einen bestehenden behebt.

**Keine Abnahmekriterien, keine Umsetzungsdetails.** Das ist Arbeit für
`capture-requirement` im zweiten Schritt.

### Phase 6 — Ablegen

1. Nächste freie Nummer: höchste in `delivery/analyze-feedback/` plus 1, Format
   `af-NNN`.
2. Datei nach `delivery/analyze-feedback/af-NNN-<kurzform>.md` (Vorlage unten).
3. Zeig sie dem Betreiber vollständig.
4. Nach seiner Bestätigung: committen, nach `dev` pushen.

Bei Änderungswünschen: einarbeiten, erneut zeigen. Nicht pushen, bevor
er einverstanden ist.

### Phase 7 — Den zweiten Schritt benennen

Sag ihm zum Schluss, wie es weitergeht:

> Wenn du daraus ein Requirement machen willst, nimm
> `capture-requirement` und gib die Analyse als Ausgangsmaterial an —
> dann fängt sie nicht bei null an.

**Mach den zweiten Schritt nicht selbst**, auch nicht, wenn es naheliegt.
Die Trennung ist der Zweck: Zwischen Analyse und Requirement steht seine
Entscheidung.

## Vorlage

```markdown
---
id: af-NNN
app: <repo-name>
created: <YYYY-MM-DD>
basiert_auf: <af-ID, nur wenn diese Analyse eine frühere fortschreibt>
---

# Der Eindruck

<was der Betreiber gesagt hat, in seinen Worten — nicht geglättet>

# Was ich gefunden habe

<die Belege, mit Fundstelle: Dateiname, Requirement-Nummer, Codestelle.
Gezählt, wo Zählen möglich war.>

# Das Muster

<ein Satz, der eine Ursache nennt. Oder: "Einzelfall, kein Muster
erkennbar.">

# Was dagegen spricht

<die Gegenprobe aus Phase 4: die einfachere Erklärung, die Lücke im
Beleg, das Gegenargument. Steht hier nichts, wurde nicht gesucht.>

# Kandidaten

## 1. <Titel>

- **Ändert:** <was anders wäre>
- **Adressiert:** <welchen Befund>
- **Löst nicht:** <was offen bliebe>

## 2. <Titel>

…

# Nicht betrachtet

<was zum Thema gehört, aber bewusst außen vor blieb — und warum>
```

## Wenn eine Analyse eine frühere fortschreibt

Der Betreiber arbeitet iterativ: Feedback, Umsetzung, neues Feedback zur
verbesserten Fassung. Betrifft ein Eindruck etwas, das eine frühere
Analyse schon behandelt hat, dann:

- Setze `basiert_auf: af-NNN` ins Frontmatter.
- Sieh nach, was aus den damaligen Kandidaten wurde. Umgesetzt? Dann ist
  die Frage: Hat es gewirkt?
- **Sag es, wenn es nicht gewirkt hat.** Eine Analyse, die einen
  früheren Befund als unzureichend ausweist, ist wertvoller als eine,
  die ihn wiederholt.

Das ist die eigentliche Schleife: Nicht nur die App wird besser, sondern
auch das Verständnis davon, was an ihr fehlt.

## Was du nie tust

- **Ein Requirement schreiben.** Auch nicht „als Entwurf", auch nicht
  „nur als Skizze". Die Trennung ist der ganze Zweck.
- **Code ändern.** Die Analyse liest; sie fasst nichts an.
- **Einen Zusammenhang behaupten, den du nicht belegen kannst.** Lieber
  „Einzelfall" als ein erfundenes Muster.
- **Den Eindruck glattbügeln.** „Mühsam" bleibt „mühsam" und wird nicht
  zu „suboptimale Nutzerführung".
- **Mehr als zwei Rückfragen stellen.** Was du selbst herausfinden
  kannst, findest du selbst heraus.
- **Dem Betreiber recht geben, weil er der Betreiber ist.** Findest du,
  dass sein Eindruck nicht trägt, schreibst du das hin — mit Beleg.
- **Ablegen, bevor er die Analyse gesehen hat.**
