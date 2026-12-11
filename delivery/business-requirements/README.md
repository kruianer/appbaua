# Business Requirements

Hier beschreibst du, was deine App tun soll — nicht wie. Der Worker macht
daraus nach und nach Requirement-Entwürfe (Task-Typ "Business
Requirements", req-060). Es gibt zwei Formen; empfohlen ist die erste.

## Eine Datei je Business Requirement (empfohlen)

Jedes Business Requirement ist eine eigene Datei (req-070). Ihr Ordner
sagt, wie weit sie ist. Es gibt sechs Ordner:

| Ordner | Bedeutung | Wer legt sie dorthin |
|---|---|---|
| `draft/` | noch nicht fertig geschrieben; der Worker rührt es nicht an | du (oder der Skill `capture-business-requirements`) |
| `ready/` | fertig geschrieben; wartet auf die Prüfung von `baut_auf` bzw. auf den Entwurf | du (oder der Skill) |
| `planning/` | `baut_auf` ist geprüft, jede Grundlage ist mindestens geplant; hier holt der Planer sie ab (req-073) | der Task "Abhängigkeiten" (req-072) |
| `in-progress/` | wird gerade zu einem Entwurf verarbeitet | der Task "Business Requirements" |
| `done/` | ein Requirement-Entwurf ist daraus entstanden, der Planer hat es übergeben (oder es ist schon gebaut) | der Task "Business Requirements" oder der Planer (req-073) |
| `failed/` | die Verarbeitung ist gescheitert; der Grund steht im Verlauf | der Task "Business Requirements" oder der Planer |

Der Dateiname beginnt mit der Kennung, z.B.
`ready/GAS-01-gaesteliste-mit-nickname.md`; dieselbe Kennung steht im
Frontmatter als `id`:

```markdown
---
id: "GAS-01"
titel: "GAS-01 Gästeliste mit Nickname als einziger Pflichtangabe"
schicht: grundobjekt
baut_auf: ["ALL-01"]
---

## GAS-01 Gästeliste mit Nickname als einziger Pflichtangabe

Es gibt eine Gästeliste. Pro Gast ist nur der Nickname Pflicht.
```

`schicht` sagt, was zuerst gebaut werden muss (req-071):

| Schicht | Was dort hineingehört |
|---|---|
| `fundament` | Anmeldung, Mandanten, Datenhaltung, Betriebsfähigkeit — was vor allem anderen stehen muss |
| `stammdaten` | Was gepflegt wird, bevor der Betrieb läuft |
| `grundobjekt` | Die Kernobjekte der App und ihr Lebenszyklus: anlegen, ändern, löschen |
| `funktion` | Was eine bestehende Fähigkeit ergänzt: auswerten, filtern, exportieren, empfehlen |

`baut_auf` nennt die Kennungen der Business Requirements, ohne die
dieses nicht gebaut werden kann — `baut_auf: []`, wenn es auf nichts
aufbaut.

### Abhängigkeiten prüfen: `ready/` → `planning/`

Der Task "Abhängigkeiten" (req-072) läuft höchstens einmal am Tag je Repo
und nur, wenn in `ready/` etwas liegt. Er kommt **ausgeschaltet** an: In
appbaua unter Tasks schaltest du ihn ein.

- Eine Abhängigkeit ist erfüllt, wenn das Business Requirement, auf das
  `baut_auf` zeigt, in `planning/` oder `done/` liegt — also mindestens
  geplant ist. Sind alle erfüllt, geht die Datei nach `planning/`. Was im
  selben Lauf nach `planning/` geht, zählt dabei schon als geplant.
- Liegt eine Grundlage noch in `draft/`, `ready/`, `in-progress/` oder
  `failed/`, bleibt die Datei in `ready/`; der Verlauf nennt, worauf sie
  wartet. Nennt `baut_auf` eine Kennung, die es nicht gibt, bleibt sie
  ebenfalls in `ready/`, und der Verlauf nennt die Kennung.
- Er liest eine Übersicht aus Kennung, Titel und Schicht über alle
  Business Requirements und öffnet nur die Dateien in `ready/` ganz.
  Baut eine erkennbar auf etwas auf, das in ihrem `baut_auf` fehlt (etwa
  weil es inzwischen dazugekommen ist), **ergänzt** er die Kennung; der
  Verlauf nennt die Ergänzung mit Grund. Er **entfernt nie** etwas, das
  du eingetragen hast — hält er einen Eintrag für falsch, steht sein
  Zweifel im Verlauf.
- Fehlt `baut_auf` ganz (alter Bestand), prüft er die Datei, trägt das
  Feld nach und nennt sie im Verlauf. Kam die Prüfung nicht zu Ende,
  bleibt so eine Datei in `ready/` bis zum nächsten Lauf.
- Er ändert die Schicht nicht, keinen Code und nichts außer
  Business-Requirement-Dateien.

Ist er ausgeschaltet, bleibt alles wie bisher: Aus `ready/` entstehen
über den Task "Business Requirements" Entwürfe. Ist er eingeschaltet,
wandert, was er freigibt, nach `planning/` — der Task "Business
Requirements" nimmt Dateien nur aus `ready/` und `in-progress/`, nie aus
`planning/`.

### Übergeben: `planning/` → `done/` (Planer)

Der Task "Planer" (req-073) nimmt die Business Requirements aus
`planning/` und gibt sie **ohne Rückfrage** an die Umsetzung: Aus jedem
entsteht ein Requirement direkt in `delivery/requirements/ready/`, das
Business Requirement selbst geht nach `done/`. Er kommt
**ausgeschaltet** an: In appbaua unter Tasks schaltest du ihn ein.

- **Reihenfolge:** Eine Grundlage bekommt immer die kleinere
  Requirement-Nummer als das, was darauf aufbaut. Weil der Worker die
  Requirements eines Repos der Reihe nach baut, ist die Grundlage
  fertig, bevor das Abhängige beginnt. Unter Gleichrangigen geht es nach
  Schicht, dann nach Dateiname.
- **Vorzugslimit:** Liegen schon so viele unbearbeitete Requirements in
  `delivery/requirements/ready/`, wie das Vorzugslimit erlaubt, übergibt
  er nichts und wartet auf den Worker; sonst füllt er bis zum Limit auf.
  Einstellbar unter Einstellungen, für alle Repos gemeinsam; Startwert 5.
- Eine Grundlage in `done/` gilt als übergeben. Liegt sie noch in
  `draft/`, `ready/`, `in-progress/` oder `failed/` (oder gibt es sie
  nicht), bleibt die Datei in `planning/`; der Verlauf sagt warum.
  Zeigen Abhängigkeiten im Kreis, übergibt er keines davon und nennt den
  Kreis — die übrigen gehen weiter. Fehlt `baut_auf`, gilt die Datei als
  "hängt von nichts ab"; der Verlauf nennt sie.
- Entsteht kein Requirement (oder widerspricht es der Vision), geht die
  Datei nach `failed/`; der Grund steht im Verlauf. Ist es schon gebaut,
  geht sie mit einer Notiz in `schon-gebaut/` nach `done/`.
- Er liest eine Übersicht (Kennung, Titel, Schicht, `baut_auf`) und
  öffnet je Lauf höchstens zwanzig Dateien ganz; ein Lauf bleibt unter
  zwanzig Minuten. Der Verlauf nennt, was übergeben wurde, in welcher
  Reihenfolge und warum.

Ist der Planer ausgeschaltet, bleibt `planning/` liegen; aus `ready/`
entstehen über den Task "Business Requirements" weiter Entwürfe, die auf
deine Freigabe warten.

### Entwürfe: `ready/` → `done/`

- Der Worker nimmt zuerst, was in `in-progress/` liegengeblieben ist
  (ein abgebrochener Lauf), dann `ready/` — jeweils nach Schicht
  (`fundament`, `stammdaten`, `grundobjekt`, `funktion`) und innerhalb
  einer Schicht nach Dateiname. Eine Datei ohne oder mit unbekannter
  Schicht kommt trotzdem dran — zuletzt; der Verlauf nennt sie.
- Er schiebt die Datei nach `in-progress/`, lässt den Entwurf schreiben
  und legt sie mit dem Entwurf nach `done/`. Entsteht kein Entwurf, geht
  sie nach `failed/`; der Grund steht im Verlauf.
- Der Fortschritt ist der Ordner: Löschst du einen Entwurf, bleibt die
  Datei in `done/` und wird **nicht** erneut verarbeitet. Soll sie noch
  einmal drankommen, schiebe sie zurück nach `ready/`.
- Allgemeines, das keine Anforderung ist (Rollen, Begriffe, was die App
  nicht kann, Entscheidungsprotokoll), gehört nach `ueberblick/` — nie
  direkt in diesen Ordner, sonst liest der Worker es als Dokument.
- Angelegt werden die Dateien am besten mit dem Skill
  `capture-business-requirements`. Er teilt auch ein vorhandenes
  Dokument (die zweite Form) einmalig in Dateien auf und trägt Schicht
  und `baut_auf` in vorhandene Dateien nach.

## So legst du ein Dokument ab

Die frühere Form, die weiter funktioniert: ein Sammeldokument mit vielen
Business Requirements. Es hat keine Schichten und wird in
Dokumentreihenfolge verarbeitet.

1. Speichere das Dokument als Markdown-Datei (`.md`) direkt in diesem
   Ordner, z.B. `delivery/business-requirements/ischenka.md`, und
   committe/pushe es auf den Branch, auf dem der Worker arbeitet.
2. Jedes Business Requirement ist eine **Überschrift** mit dem Text
   darunter. Am besten beginnt die Überschrift mit einer **Kennung**:

   ```markdown
   ## BR-001 Einkaufsliste anlegen

   Man kann eine Einkaufsliste anlegen und ihr einen Namen geben.

   ## BR-002 Einkaufsliste teilen
   ...
   ```

   Eine Kennung sind Großbuchstaben mit einer Nummer: `BR-001`, `BR 12`,
   `FR-3.2`, `REQ_7`. Überschriften ohne Kennung (Kapitel, Einleitung)
   gelten dann als Gliederung und werden nicht bearbeitet;
   Unterüberschriften gehören zum Business Requirement darüber.
3. Hat kein Business Requirement eine Kennung, nimmt der Worker die
   Überschriften der häufigsten Ebene (meist `##`) und erkennt jedes
   Business Requirement an seinem Überschriftentext. Dann gilt: Wer eine
   Überschrift umformuliert, schafft ein neues Business Requirement.

Die `README.md` hier ist kein Dokument. Mehrere Dokumente werden nach
Dateiname abgearbeitet, jedes von vorn nach hinten. Das Dokument bleibt
deines — der Worker liest es nur.

Bei einem Dokument gilt ein Business Requirement als bearbeitet, solange
irgendwo unter `delivery/requirements/` (draft, ready, in-progress, done,
failed) ein Entwurf davon liegt oder eine Notiz in `schon-gebaut/`.
Löschst du einen Entwurf oder eine Notiz, ist es wieder offen und kommt
beim nächsten Lauf erneut dran.

## Was in beiden Fällen gilt

- Pro Lauf nimmt der Worker die nächsten 10 noch offenen Business
  Requirements und schreibt für jedes einen Entwurf nach
  `delivery/requirements/draft/`. Dort wartet er auf deine Freigabe:
  Erst wenn du ihn nach `ready/` schiebst, wird er umgesetzt.
- Wie viele Läufe es pro Woche und Repo gibt und wie viele davon am
  selben Tag, stellst du in appbaua unter Einstellungen → "Tempo der
  Business Requirements" ein (Standard: 20 pro Woche, 4 pro Tag).
- Was der Worker annehmen musste, steht im Entwurf unter "# Annahmen".
- Woher ein Entwurf stammt, steht in seinem Frontmatter
  (`business_requirements_dokument`, `business_requirement`) und unter
  "# Herkunft".
- Ist ein Business Requirement schon gebaut, entsteht kein Entwurf,
  sondern eine kurze Notiz in `schon-gebaut/`; der Grund steht im
  Verlauf. Eine Datei geht dann trotzdem nach `done/`.
