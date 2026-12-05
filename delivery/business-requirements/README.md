# Business-Requirements-Dokumente

Hier legst du ein Dokument ab, in dem du viele Business Requirements
deiner App beschrieben hast — was sie tun soll, nicht wie. Der Worker
macht daraus nach und nach Requirement-Entwürfe (Task-Typ "Business
Requirements", req-060).

## So legst du ein Dokument ab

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

## Was dann passiert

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
  Verlauf.
- Ein Business Requirement gilt als bearbeitet, solange irgendwo unter
  `delivery/requirements/` (draft, ready, in-progress, done, failed) ein
  Entwurf davon liegt oder eine Notiz in `schon-gebaut/`. Löschst du
  einen Entwurf oder eine Notiz, ist es wieder offen und kommt beim
  nächsten Lauf erneut dran.
