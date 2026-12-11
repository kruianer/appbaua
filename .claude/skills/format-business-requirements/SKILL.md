---
name: format-business-requirements
description: Bringt ein Business-Requirements-Dokument in das Format, das der Worker lesen kann (Task-Typ "Business Requirements", req-060) — egal wie es vorher aussah: Tabellen, Listen, Nummerierungen, Fließtext. Nutze diesen Skill, wenn der Betreiber ein Business-Requirements-Dokument in ein Repo gelegt hat und es verarbeitet werden soll ("bring das BR-Dokument ins richtige Format", "der Worker liest mein Dokument nicht", "wandle das um"). Prüft das Ergebnis gegen den echten Parser des Workers, bevor es abgelegt wird. Schreibt KEINE Requirements — das macht der Worker daraus.
---

# Business-Requirements-Dokument ins Worker-Format bringen

Du wandelst ein Business-Requirements-Dokument so um, dass der Worker
jedes einzelne Business Requirement findet — und du **prüfst**, dass er
es tut, bevor du fertig bist.

## Warum das nötig ist

Der Worker erkennt ein Business Requirement an einer **Überschrift mit
Kennung**. Betreiber schreiben ihre Dokumente aber so, wie sie für
*Menschen* lesbar sind: als Tabelle mit ID-Spalte, als nummerierte
Liste, als Fließtext mit Absätzen.

Am 05.12.2026 ist genau das passiert: Ein Dokument mit 208 Anforderungen
in Tabellenzeilen (`| GAS-01 | ... | fix |`) hatte nur 22 Kapitel-
Überschriften. Der Worker fiel auf seine Ausweichregel zurück und
begann, aus **einem Kapitel** ein Requirement zu machen — mit zehn
Anforderungen darin. Unbrauchbar, und erst nach dem Container-Stopp
aufgefallen.

Dieser Skill verhindert das. Nicht indem er das Format vorschreibt,
sondern indem er jedes Format annimmt und umwandelt.

## Sprache

Gespräch und Ergebnis in der Sprache, in der der Betreiber schreibt.
Das umgewandelte Dokument behält die Sprache des Originals.

## Das Zielformat

Der Parser (`lib/business-requirements.ts` in appbaua) sucht:

```markdown
## GAS-01 Gästeliste mit Nickname als einziger Pflichtangabe

Es gibt eine Gästeliste. Pro Gast ist nur der Nickname Pflicht;
Vorname, Nachname, E-Mail und Telefonnummer sind optional.
```

Dabei gilt:

- **Kennung am Anfang der Überschrift**, Regex:
  `^([A-Z][A-Z0-9]{0,9}[-_ ]?\d+(?:\.\d+)*)(?![\w.])`
  Erkannt: `GAS-01`, `BR-001`, `BR 12`, `FR-3.2`, `REQ_7`, `ALL-10`
  NICHT erkannt: `Kapitel 3` (klein), `1.2 Login` (keine Buchstaben),
  `GAS-01a` (Buchstabe nach der Nummer)
- **Alle BR auf derselben Überschriftenebene.** Tragen manche eine
  Kennung und andere nicht, gelten nur die mit Kennung als BR; der Rest
  ist Gliederung. Das ist der Normalfall und erwünscht.
- **Der Abschnitt** reicht von der Überschrift bis zur nächsten
  gleichrangigen — alles darin geht an Claude.
- **Unterüberschriften** eines BR gehören zu ihm, solange sie tiefer
  liegen und keine eigene Kennung tragen.
- Kennungen in ```-Blöcken werden ignoriert.

Die Datei liegt in `delivery/business-requirements/`, endet auf `.md`
und heißt nicht `README.md`.

## Ablauf

### Phase 0 — Repo holen

`git pull` auf dem Branch, auf dem der Worker arbeitet. Ohne das
wandelst du einen Stand um, den es nicht mehr gibt.

### Phase 1 — Das Dokument lesen und die Struktur erkennen

Lies das ganze Dokument, bevor du etwas änderst. Stelle fest:

1. **Wo stehen die Anforderungen?** Tabellenzeilen, Listenpunkte,
   Überschriften, Absätze?
2. **Gibt es Kennungen?** Wo — erste Tabellenspalte, am Zeilenanfang,
   in der Überschrift? Welches Muster (`GAS-01`, `3.2.1`, keines)?
3. **Wie viele Anforderungen sind es?** Zähle sie. Diese Zahl ist dein
   Prüfmaßstab in Phase 4.
4. **Was ist Gliederung, was Inhalt?** Kapitelüberschriften,
   Einleitungen, Entscheidungsprotokolle, "nicht enthalten"-Listen
   gehören NICHT zu den Anforderungen.
5. **Welche Zusatzangaben gibt es?** Status-Spalten, Priorität,
   Querverweise, Quellenangaben.

Sag dem Betreiber, was du gefunden hast, mit Zahlen: *"208 Anforderungen
in 17 Tabellen, Kennungen in der ersten Spalte (ALL-, GAS-, EVT- …),
dazu eine Status-Spalte mit 205 × fix und 3 × gestrichen."*

### Phase 2 — Rückfragen, aber nur die nötigen

Höchstens **zwei** Fragen, und nur zu dem, was du nicht entscheiden
kannst:

- **Mehrdeutige Gliederung:** Ist "19. Ausdrücklich nicht enthalten"
  eine Anforderung oder eine Abgrenzung? Frage, wenn es nicht
  offensichtlich ist.
- **Status ohne klare Bedeutung:** Was heißt "offen", "geplant",
  "Nice-to-have" — soll daraus ein Requirement entstehen?

**Nicht fragen**, was im Dokument steht oder was du messen kannst.

Ohne Kennungen im Original: vergib welche. Leite das Präfix aus dem
Kapitel ab (Kapitel "Gäste" → `GAS-`), nummeriere fortlaufend, und
**sag dem Betreiber, dass du das getan hast** — die Kennungen sind
künftig die Identität der Anforderung.

### Phase 3 — Umwandeln

Für jede Anforderung entsteht ein Abschnitt:

```markdown
## <KENNUNG> <Titel>

<der Anforderungstext, unverändert>

<Zusatzangaben als eigene Zeilen>
```

Dabei gilt:

- **Den Text nicht umformulieren.** Du wandelst das Format, nicht den
  Inhalt. Was der Betreiber geschrieben hat, bleibt wörtlich stehen.
- **Der Titel** entsteht aus dem Anforderungstext: der erste Satz oder
  seine Kernaussage, knapp. Steht im Original schon ein Titel, nimm ihn.
- **Zusatzangaben bleiben erhalten**, als Zeilen unter dem Text:
  `Status: fix`, `Siehe auch: CHAT-05`, `Priorität: Nice-to-have`.
  Claude braucht sie, um das Requirement zu schreiben.
- **Gestrichene Anforderungen kommen NICHT ins Ergebnis.** Was der
  Betreiber gestrichen, ersetzt oder durchgestrichen hat, soll kein
  Requirement werden. Nenne sie dem Betreiber, damit er widersprechen
  kann.
- **Kapitelstruktur erhalten**, aber eine Ebene höher als die BR: aus
  `## 5. Gäste` wird `# 5. Gäste`, damit die BR auf `##` liegen. So
  bleibt das Dokument gegliedert, ohne dass Kapitel als BR zählen.
- **Die Einleitung** (Titelzeile, Vorwort, Rollen-Glossar) bleibt vorn
  stehen, ohne Kennung. Sie ist Gliederung.

### Phase 4 — Gegen den echten Parser prüfen (nicht überspringen)

Das ist der Schritt, der diesen Skill von einer Handarbeit
unterscheidet. **Rate nicht, ob es passt — messe es.**

Der Parser liegt in appbaua: `lib/business-requirements.ts`, Funktionen
`parseBusinessRequirements(doc, text)` und `businessRequirementDocs()`.
Lass ihn über dein Ergebnis laufen:

```bash
# im appbaua-Repo, mit dem umgewandelten Dokument als Eingabe
npx tsx -e "
  import { parseBusinessRequirements } from './lib/business-requirements';
  import { readFileSync } from 'node:fs';
  const brs = parseBusinessRequirements('doc.md', readFileSync('<pfad>', 'utf8'));
  console.log(brs.length);
  console.log(brs.slice(0, 5).map(b => b.key + '  ' + b.heading).join('\n'));
  console.log(brs.map(b => b.key).filter((k, i, a) => a.indexOf(k) !== i));
"
```

Prüfe drei Dinge:

1. **Die Zahl** stimmt mit Phase 1 überein (abzüglich der gestrichenen).
2. **Keine doppelten Kennungen** — der Parser nimmt bei Dubletten nur
   die erste, der Rest verschwindet still.
3. **Die ersten und letzten fünf** sehen richtig aus: Kennung erkannt,
   Titel sinnvoll, Text vollständig.

Stimmt etwas nicht, geh zurück zu Phase 3. **Lege nichts ab, was du
nicht geprüft hast.**

### Phase 5 — Fortschritt prüfen, bevor du ersetzt

Hat der Worker aus diesem Dokument schon Entwürfe gemacht, hängt sein
Fortschritt am Paar **(Dateiname, Kennung)**. Ändert sich eines davon,
gilt die Anforderung als neu — und du bekommst Dubletten.

Sieh nach, bevor du schreibst:

```bash
grep -rl "business_requirements_dokument" delivery/requirements/
ls delivery/business-requirements/schon-gebaut/ 2>/dev/null
```

- **Keine Entwürfe vorhanden:** Alles gut, weiter.
- **Entwürfe vorhanden, Dateiname und Kennungen bleiben:** Auch gut —
  sag es dem Betreiber ausdrücklich.
- **Dateiname oder Kennungen ändern sich:** **Halt.** Sag dem
  Betreiber, wie viele Entwürfe betroffen sind und dass sie als neu
  gelten würden. Er entscheidet: Kennungen beibehalten, oder die
  bestehenden Entwürfe löschen und neu anfangen.

### Phase 6 — Ablegen

1. Das umgewandelte Dokument **ersetzt das Original** am selben Ort,
   unter demselben Namen. Git behält das Original in der Historie.
2. Zeig dem Betreiber vorher: die Zahl der BR, die ersten drei
   Abschnitte, die weggelassenen gestrichenen, und — falls du welche
   vergeben hast — die neuen Kennungen.
3. **Erst nach seiner Bestätigung** committen und pushen.

Commit-Nachricht: was umgewandelt wurde, wie viele BR entstanden, was
weggelassen wurde.

### Phase 7 — Sagen, wie es weitergeht

> Das Dokument liegt jetzt im Format, das der Worker liest. Beim
> nächsten Lauf nimmt er die ersten zehn Business Requirements und
> schreibt Entwürfe nach `delivery/requirements/draft/`. Dort warten
> sie auf deine Freigabe.

Biete danach an, das Dokument mit `capture-business-requirements`
einmalig in eine Datei je Anforderung aufzuteilen (req-070): Dann ist
der Ordner der Fortschritt, und ein verlorener Entwurf wirft ihn nicht
mehr zurück.

Nenne dabei die Zahlen, die er braucht: **10 Entwürfe pro Lauf,
höchstens 5 Läufe pro Woche und Repo** — bei 208 BR also rund vier bis
fünf Wochen.

Prüfe zum Schluss, ob der Worker überhaupt läuft (Hauptschalter,
Container, Repo aktiv). Steht er, nützt das beste Format nichts.

## Was du nie tust

- **Den Inhalt umformulieren.** Du wandelst das Format. Der Text des
  Betreibers bleibt sein Text.
- **Ablegen, ohne gegen den Parser geprüft zu haben.** Phase 4 ist
  nicht optional — sie ist der Grund, warum es diesen Skill gibt.
- **Ein Requirement schreiben.** Das macht der Worker daraus. Du
  bereitest nur vor.
- **Anforderungen zusammenfassen oder aufteilen.** Was der Betreiber
  als eine Anforderung geschrieben hat, bleibt eine.
- **Gestrichene stillschweigend mitnehmen oder weglassen.** Weglassen
  ja — aber gesagt.
- **Kennungen ändern, wenn schon Entwürfe daran hängen**, ohne den
  Betreiber zu warnen. Das erzeugt Dubletten, die er von Hand aufräumen
  muss.
- **Ersetzen, ohne vorher zu zeigen, was entsteht.**
