# Business Requirements

Hier beschreibst du, was deine App tun soll — nicht wie. Der Worker macht
daraus nach und nach Requirement-Entwürfe (Task-Typ "Business
Requirements", req-060). Es gibt zwei Formen; empfohlen ist die erste.

## Eine Datei je Business Requirement (empfohlen)

Jedes Business Requirement ist eine eigene Datei (req-070). Ihr Ordner
sagt, wie weit der Worker damit ist — dieselben Postfächer wie bei den
Requirements:

| Ordner | Bedeutung |
|---|---|
| `draft/` | noch nicht fertig geschrieben; der Worker rührt es nicht an |
| `ready/` | fertig; der Worker macht daraus einen Requirement-Entwurf |
| `in-progress/` | wird gerade verarbeitet |
| `done/` | ein Requirement-Entwurf ist daraus entstanden |
| `failed/` | die Verarbeitung ist gescheitert; der Grund steht im Verlauf |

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
aufbaut. Der Worker sortiert noch nicht danach; es ist für später
erfasst.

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
