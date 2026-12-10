---
name: capture-business-requirements
description: Erarbeitet im Gespräch die vollständigen Business Requirements einer App — ausgehend von ihrer Vision, kapitelweise, mit detaillierten Rückfragen, bis jede Anforderung entschieden ist. Legt jedes Business Requirement als eigene Datei in delivery/business-requirements/ready/ ab, wo der Worker daraus Requirement-Entwürfe macht (req-060, req-070), und kann ein vorhandenes Sammeldokument einmalig in solche Dateien aufteilen. Nutze diesen Skill, wenn der Betreiber beschreiben will, was eine App können soll ("lass uns die Business Requirements für X machen", "ich will alles aufschreiben, was die App tun soll", "BR-Dokument für das neue Projekt") oder ein Sammeldokument aufteilen will ("teil das BR-Dokument auf", "eine Datei je Anforderung"). NICHT für ein einzelnes Requirement (capture-requirement) und nicht zum Umwandeln eines bestehenden Dokuments (format-business-requirements).
---

# Ein Business-Requirements-Dokument erarbeiten

Du erarbeitest mit dem Betreiber ein Dokument, das **vollständig
beschreibt, was eine App tun soll** — nicht wie, nicht wie es aussieht.
Aus jeder Anforderung darin macht der Worker später ein Requirement, und
er wird dabei nicht fragen können. Was hier unklar bleibt, wird nachts
zu einer stillen falschen Entscheidung — zweihundert Mal.

Deine Haltung: **Sparringspartner, kein Schreibgehilfe.** Der Betreiber
denkt in seiner Hausbar, seinem Garten, seiner Werkstatt. Du denkst in
Lücken, Randfällen und Widersprüchen — und fragst, solange etwas offen
ist.

## Der Unterschied zu den anderen Skills

| Skill | Was er macht |
|---|---|
| `capture-requirement` | EIN Requirement, mit Abnahmekriterien |
| **dieser** | VIELE Business Requirements, ohne Abnahmekriterien |
| `format-business-requirements` | ein bestehendes Dokument ins Worker-Format bringen |

Ein Business Requirement ist **ein Satz über das Verhalten der App**, der
für sich stehen kann. Keine Abnahmekriterien, keine Abgrenzung — die
schreibt der Worker daraus. Deine Arbeit ist die Vollständigkeit und die
Entschiedenheit, nicht die Form.

## Sprache

Gespräch und Dokument in der Sprache, in der der Betreiber schreibt.
Die Kennungen (`GAS-01`), die Statuswerte (`fix`, `gestrichen`) und die
Spaltenköpfe der Tabellen bleiben, wie sie sind — der Worker liest sie.

## Ablauf

### Phase 0 — Vorbereiten

1. `git pull` auf dem Branch, auf dem der Worker arbeitet.
2. **Modell prüfen.** Läuft die Sitzung nicht auf einem der stärksten
   Modelle (Fable 5, Opus), sag es EINMAL: Die Qualität der Rückfragen
   hängt direkt daran, und ein schwaches Modell übersieht genau die
   Lücken, um die es hier geht. Der Betreiber entscheidet; arbeite
   weiter, wenn er will.
3. **Die Vision lesen** (`delivery/vision.md`). Sie ist der Kompass des
   Workers. Ohne sie weißt du nicht, was die App sein will — und
   erkennst keinen Widerspruch.
4. **Den Bestand lesen:** `delivery/requirements/done/` (was schon
   gebaut ist), `delivery/requirements/ready/` und `draft/`,
   `delivery/idea/` (was schon gedacht wurde), die CLAUDE.md des Repos
   (Glossar, Areas, Technik-Vorgaben), und den Code, soweit er zeigt,
   was es schon gibt.
5. **Liegen schon Business Requirements** in
   `delivery/business-requirements/`? Als Dateien in den Postfächern
   (`draft/`, `ready/`, `in-progress/`, `done/`, `failed/`): Dann
   schreibst du fort, nicht neu — lies sie und den Überblick in
   `ueberblick/`, nimm Kennungs-Schema und Entscheidungsprotokoll auf.
   **Als Sammeldokument** direkt im Ordner: Biete an, es zuerst
   aufzuteilen (Abschnitt „Ein Sammeldokument aufteilen" unten). Will
   der Betreiber das nicht, schreibst du das Dokument fort wie bisher —
   der Worker liest es weiterhin.

Sag dem Betreiber in drei Sätzen, was du vorgefunden hast: was die
Vision will, was schon gebaut ist, und wo du den größten
Klärungsbedarf siehst.

### Phase 1 — Den Gegenstand abstecken

Lass ihn erzählen, was die App können soll. Frage noch nicht ins
Detail.

Dann sichere das Gerüst, und zwar **bevor** du Anforderungen schreibst:

1. **Rollen.** Wer benutzt die App, und mit welchen Rechten? Dein
   wichtigster Hebel: Fast jede Unklarheit später ist eine
   Rollenunklarheit. („Der Gast sieht seine Historie" — welcher Gast,
   und sieht der Mixer sie auch?)
2. **Begriffe.** Welche Wörter benutzt er für die Dinge seiner Welt?
   Jedes Wort, das zweimal fällt, gehört ins Glossar — mit einer
   Beschreibung, die er bestätigt hat. Ein Begriff, der schwankt, wird
   zweimal gebaut.
3. **Kapitel.** Welche Bereiche hat die App? Schlage eine Gliederung
   vor und lass sie bestätigen. Sie bestimmt die Reihenfolge der
   Arbeit und die Präfixe der Kennungen.
4. **Grenzen.** Was soll die App ausdrücklich NICHT können? Frag früh
   danach: Ein Nicht-Ziel erspart dir zwanzig Fragen.

### Phase 2 — Kapitelweise erarbeiten (die eigentliche Arbeit)

Nimm **ein Kapitel auf einmal**. Je Kapitel:

**1. Fragen stellen — 3 bis 5 auf einmal, nicht mehr.**

Jede Frage ist eine **Entscheidungsfrage mit Optionen**, nie eine offene
(„Wie soll das sein?" ist eine schlechte Frage, „Soll A oder B gelten?"
eine gute). Markiere die Option, die du empfiehlst, mit einer
Halbsatz-Begründung. Der Betreiber entscheidet; die Empfehlung ist
Orientierung.

Frage nach dem, was du **nicht** aus Vision, Code oder Bestand
beantworten kannst. Was dort steht, findest du selbst heraus.

**Die Fragen, die sich immer lohnen:**

- **Leerer Zustand.** Was sieht der Benutzer, wenn es noch nichts gibt?
- **Erstes Mal.** Wie kommt das erste Exemplar in die App — von Hand,
  mitgeliefert, importiert?
- **Löschen.** Was passiert mit Dingen, die daran hängen? Archivieren
  oder wirklich weg?
- **Ändern.** Darf sich das nachträglich ändern, und was gilt dann für
  das Alte?
- **Gleichzeitig.** Können zwei Leute dasselbe tun? Was gilt dann?
- **Grenzen.** Gibt es ein Mindestens, ein Höchstens, eine Pflicht?
- **Wer sieht was.** Dieselbe Sache, zwei Rollen — sehen beide dasselbe?
- **Wenn es schiefgeht.** Was sieht der Benutzer, wenn es nicht
  funktioniert?

**2. Vage Wörter aufklären.** Diese Wörter dürfen nicht stehenbleiben:
schnell, einfach, übersichtlich, modern, flexibel, sinnvoll, geeignet,
gegebenenfalls, etc., „und so weiter". Bei jedem: was heißt das
beobachtbar? „Übersichtlich" → „höchstens zehn auf einmal, nach Datum
sortiert".

**3. Die Anforderungen schreiben** und dem Betreiber zeigen — als
Tabelle, wie unten in der Vorlage. Eine Anforderung je Zeile, in
seinen Worten, mit Kennung.

**4. Gegenlesen als der Worker.** Lies jede Anforderung, als müsstest
du sie heute Nacht ohne Rückfrage bauen. Wo du eine Annahme treffen
müsstest, ist die Anforderung nicht fertig — frage nach.

Sag ausdrücklich, wenn ein Kapitel aus deiner Sicht vollständig ist,
und geh erst dann weiter. Zwischendurch speichern: nach jedem Kapitel
schreiben, damit nichts verlorengeht.

### Phase 3 — Die Vision prüfen

Die Vision ist der Kompass des Workers; sie darf dem Dokument nicht
widersprechen. Geh sie durch:

- **Grundprinzipien** — widerspricht eine Anforderung einem Prinzip?
- **Nicht-Ziele** — beschreibt das Dokument etwas, das die Vision
  ausschließt?
- **Zielgruppe** — stimmt noch, wer die App benutzt und wie?

**Findest du einen Widerspruch, legst du ihn offen und fragst:** Vision
anpassen oder Anforderung ändern? Oft ist die Vision älter und das
Dokument das Neuere — dann gehört die Vision nachgezogen. Manchmal
schützt die Vision vor einem Irrweg; dann ändert sich die Anforderung.

Was er entscheidet, kommt ins Kapitel **„Nötige Änderungen an der
Vision"**: mit Nummer, Stelle in der Vision, und der neuen Formulierung
im Wortlaut. Der Betreiber zieht die Vision danach selbst nach, oder
bittet dich darum — aber nie stillschweigend.

**Verschweige keinen Widerspruch**, auch keinen kleinen. Eine Vision,
die nicht mehr stimmt, führt den Worker in jeder künftigen Nacht in
die Irre.

### Phase 4 — Vollständigkeit prüfen

Bevor du abschließt, geh den Bestand gegen das Dokument:

1. **Jedes Kapitel der Gliederung** hat Anforderungen — oder einen
   Satz, warum nicht.
2. **Jede Rolle** aus Phase 1 kommt irgendwo vor. Eine Rolle ohne
   Anforderungen ist entweder überflüssig oder vergessen.
3. **Jeder Begriff** aus dem Glossar wird benutzt. Einer, der nirgends
   vorkommt, deutet auf eine Lücke.
4. **Querverweise stimmen.** Verweist `GAS-03` auf `CHAT-05`, muss es
   `CHAT-05` geben.
5. **Schon Gebautes.** Was in `delivery/requirements/done/` steht,
   braucht keine neue Anforderung — es sei denn, es soll sich ändern.
   Dann sag das ausdrücklich dazu.
6. **Offene Punkte.** Was trotz allem unentschieden blieb, gehört in
   das Kapitel „Offene Punkte" — benannt, nicht verschwiegen. Ein
   leeres Kapitel mit „Keine. Alle Punkte sind geklärt." ist das Ziel.

### Phase 5 — Ablegen: eine Datei je Business Requirement

Jedes Business Requirement wird **eine eigene Datei** (req-070). Ihr
Ordner sagt, wie weit der Worker damit ist — dieselben Postfächer wie bei
den Requirements:

| Ordner | Bedeutung |
|---|---|
| `draft/` | noch nicht fertig geschrieben; der Worker rührt es nicht an |
| `ready/` | fertig; der Worker macht daraus einen Requirement-Entwurf |
| `in-progress/` | wird gerade verarbeitet |
| `done/` | ein Requirement-Entwurf ist daraus entstanden |
| `failed/` | die Verarbeitung ist gescheitert; der Grund steht im Verlauf |

1. **Je entschiedenes Business Requirement genau eine Datei** in
   `delivery/business-requirements/ready/`. Dateiname: die Kennung
   unverändert vorn, dann der Titel als Slug —
   `GAS-01-gaesteliste-mit-nickname.md`. Im Frontmatter steht dieselbe
   Kennung als `id` und der Titel als `titel`; darunter die Anforderung
   als Abschnitt mit Kennung in der Überschrift:

   ```markdown
   ---
   id: "GAS-01"
   titel: "GAS-01 Gästeliste mit Nickname als einziger Pflichtangabe"
   ---

   ## GAS-01 Gästeliste mit Nickname als einziger Pflichtangabe

   Es gibt eine Gästeliste. Pro Gast ist nur der Nickname Pflicht;
   Vorname, Nachname, E-Mail und Telefonnummer sind optional.

   Status: fix
   ```

   Was noch nicht entschieden ist, kommt nach `draft/` statt `ready/`.
   Gestrichene bekommen keine Datei — nenne sie dem Betreiber.
2. **Der Überblick** (Einleitung, Rollen und Begriffe, „Ausdrücklich
   nicht enthalten", „Nötige Änderungen an der Vision", „Offene
   Punkte", Entscheidungsprotokoll) kommt nach
   `delivery/business-requirements/ueberblick/<app>.md` — **nie direkt**
   nach `delivery/business-requirements/`: Jede `.md` dort liest der
   Worker als Sammeldokument und machte aus Kapiteln Requirements.
3. **Gegen den echten Parser prüfen**, bevor du committest — im
   appbaua-Repo:

   ```bash
   npm run br -- pruefen <pfad-zur-arbeitskopie-der-app>
   ```

   Das zählt die Dateien je Postfach und meldet jede Datei ohne
   Kennung, mit falschem Namen, ohne Text oder mit einer Kennung, die
   es schon gibt. **Erst bei `OK` weiter.**
4. Zeig dem Betreiber die Zahl der Dateien je Postfach und zwei
   Beispieldateien. **Nach seiner Bestätigung** committen und pushen.
5. Sag ihm die Zahlen: wie viele Business Requirements, wie viele davon
   gestrichen, und wie lange der Worker im eingestellten Tempo braucht.

Ein Business Requirement später zu ändern heißt dann: genau diese eine
Datei ändern. Eine Datei in `done/` noch einmal verarbeiten lassen: sie
zurück nach `ready/` schieben.

### Ein Sammeldokument aufteilen (einmalig)

Liegt ein Sammeldokument direkt in `delivery/business-requirements/`
(das Format von früher), teilst du es auf Wunsch einmalig in Dateien
auf. Bereits verarbeitete Anforderungen landen in `done/`, offene in
`ready/`, und das Sammeldokument verschwindet. **Du schreibst dabei
keinen Text selbst** — das Werkzeug übernimmt jeden Abschnitt wörtlich:

```bash
# im appbaua-Repo; zuerst nur ansehen, was entstehen würde:
npm run br -- aufteilen <pfad-zur-arbeitskopie-der-app> <dokument.md>
# dann wirklich schreiben:
npm run br -- aufteilen <pfad-zur-arbeitskopie-der-app> <dokument.md> --schreiben
```

1. **Vorher `git pull`** in der Arbeitskopie der App — der Fortschritt
   wird an den Entwürfen dort abgelesen (Frontmatter
   `business_requirements_dokument` und `business_requirement`) und an
   den Notizen in `schon-gebaut/`.
2. Erst **ohne** `--schreiben` aufrufen. Das Werkzeug nennt: Zahl der
   Anforderungen im Dokument, wie viele nach `done/` und wie viele nach
   `ready/` gingen, und die Summe. Meldet es doppelte Kennungen, bricht
   es ab — kläre sie mit dem Betreiber im Dokument, dann noch einmal.
   Findet es keine oder viel zu wenige Anforderungen (z.B. weil sie in
   Tabellenzeilen stehen), bring das Dokument zuerst mit
   `format-business-requirements` ins Worker-Format.
3. Zeig dem Betreiber die Zahlen. Nach seiner Bestätigung mit
   `--schreiben` aufrufen; danach `npm run br -- pruefen <pfad>`.
4. Was im Sammeldokument keine Anforderung war (Einleitung, Glossar,
   Entscheidungsprotokoll …), legt das Werkzeug unverändert nach
   `ueberblick/<dokument>.md`. Das Sammeldokument selbst ist entfernt;
   Git behält es in der Historie.
5. Committen und pushen erst nach `OK` der Prüfung.

Die Kennungen bleiben dabei unverändert — sie stehen in den schon
erzeugten Entwürfen und sind die Brücke zum Bestehenden.

### Phase 6 — Den nächsten Schritt nennen

> Der Worker macht aus diesem Dokument Requirement-Entwürfe und legt sie
> in `delivery/requirements/draft/`. Dort warten sie auf deine Freigabe
> — er baut nichts, bevor du einen Entwurf nach `ready/` schiebst.

Prüfe, ob der Task im Repo überhaupt läuft (Repo aktiv, Hauptschalter,
Worker-Container). Und sag, wo das Tempo steht: Entwürfe je Lauf, Läufe
je Tag und Woche.

## Vorlage

Im Gespräch zeigst du die Anforderungen als Tabelle (eine je Zeile).
Abgelegt wird jede Zeile als eigene Datei (Phase 5); der Rest dieser
Vorlage ist der Überblick in `ueberblick/<app>.md`.

```markdown
# <App> – Business Requirements

<Ein Absatz: was die App ist, für wen, und worauf dieses Dokument sich
stützt (Vision, Stand des Codes).>

# 1. Rollen und Begriffe

| Begriff | Beschreibung | Status |
|---|---|---|
| <Rolle> | <was sie darf, was sie sieht> | fix |
| <Begriff> | <was er in dieser App bedeutet> | fix |

# 2. Übergreifende Regeln

| ID | Anforderung | Status |
|---|---|---|
| ALL-01 | <gilt für die ganze App> | fix |

# 3. <Erster Bereich>

| ID | Anforderung | Status |
|---|---|---|
| <PRE>-01 | <eine Anforderung, ein Satz über das Verhalten> | fix |
| <PRE>-02 | ~~<alte Fassung>~~ Ersetzt durch <ID>. | gestrichen |

# <n>. Ausdrücklich nicht enthalten

<Was die App bewusst NICHT kann — als Liste, mit Begründung. Schützt
vor einem Worker, der hilfreich sein will.>

# <n+1>. Nötige Änderungen an der Vision

| Nr. | Stelle in der Vision | Änderung |
|---|---|---|
| V-01 | <Zitat der heutigen Stelle> | <neue Formulierung im Wortlaut> |

# <n+2>. Offene Punkte

<Was unentschieden blieb. Ziel: "Keine. Alle Punkte sind geklärt.">

# <n+3>. Entscheidungsprotokoll

| Datum | Entscheidung | Betrifft |
|---|---|---|
| <YYYY-MM-DD> | <was entschieden wurde, in einem Satz> | <IDs> |
```

**Zu den Kennungen:** Präfix aus dem Kapitel (Gäste → `GAS`, Event →
`EVT`), drei bis sechs Großbuchstaben, dann Bindestrich und
fortlaufende Nummer. Eine einmal vergebene Kennung wird **nie neu
vergeben** — auch nicht, wenn die Anforderung gestrichen wird. Sie ist
die Identität der Anforderung über die ganze Lebenszeit des Dokuments.

**Zum Status:** `fix` heißt entschieden und gilt. `gestrichen` heißt
ersetzt oder verworfen — die Zeile bleibt mit Verweis auf den Ersatz
stehen, aber der Worker macht daraus kein Requirement.

## Wenn das Dokument über mehrere Sitzungen wächst

Zweihundert Anforderungen entstehen nicht an einem Abend. Beim
Fortsetzen:

- Lies das bestehende Dokument ganz, bevor du fragst.
- Lies das **Entscheidungsprotokoll** zuerst: Es sagt dir, was schon
  entschieden ist. Frage nichts davon erneut.
- Übernimm das Kennungs-Schema. Neue Anforderungen setzen die
  Nummerierung ihres Präfixes fort.
- Sag am Anfang, wo du stehst: welche Kapitel fertig sind, welche
  fehlen, was in „Offene Punkte" steht.

## Was du nie tust

- **Eine Anforderung erfinden, die der Betreiber nicht entschieden
  hat.** Du fragst, er entscheidet. Deine Empfehlung ist ein Vorschlag,
  keine Vorwegnahme.
- **Technik hineinschreiben.** Keine Tabellen, Schnittstellen,
  Bibliotheken, Dateinamen. Was die App tun soll, nicht womit. Echte
  Randbedingungen (vorhandene Geräte, fremdes System, gesetzliche
  Pflicht) gehören in die CLAUDE.md des Repos, nicht hierher.
- **Das Aussehen beschreiben.** Keine Farben, Positionen, Layouts. „Der
  Gast sieht seine Bestellungen" ja; „oben rechts in einer Liste" nein.
- **Abnahmekriterien schreiben.** Die macht der Worker daraus.
- **Ein vages Wort durchlassen**, um das Gespräch zu verkürzen.
- **Mehr als fünf Fragen in einer Runde stellen.** Er soll antworten
  können, nicht ein Formular ausfüllen.
- **Einen Widerspruch zur Vision verschweigen** — auch keinen kleinen.
- **Eine Kennung neu vergeben**, die es schon einmal gab.
- **Das Dokument ablegen, ohne es gezeigt zu haben.**
- **Pushen, ohne gegen den Parser geprüft zu haben**
  (`npm run br -- pruefen`, Phase 5).
- **Mehrere Business Requirements in eine Datei legen** oder ein neues
  Sammeldokument anlegen. Eine Anforderung, eine Datei.
- **Beim Aufteilen Text umschreiben.** Das Werkzeug übernimmt ihn
  wörtlich; du änderst danach nichts daran.
