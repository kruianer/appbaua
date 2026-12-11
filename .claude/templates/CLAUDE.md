# <Projektname>

Diese Datei wurde von der appbaua-Umstellung (req-012) angelegt, weil das
Repo noch keine hatte. Sie ist ein Startpunkt — passe sie an und ersetze
die Platzhalter. Eine bereits vorhandene CLAUDE.md wird von der
Umstellung nie angefasst.

## Vision

Zweck und Leitprinzipien dieses Projekts stehen in
[delivery/vision.md](delivery/vision.md). Lässt ein Requirement eine
Grauzone offen, entscheide sie im Sinne dieser Prinzipien. Datei noch
nicht vorhanden? Lege sie mit dem Skill `setup-vision` an.

## DevOps

Deploy, Umgebungen und Promotion-Regeln stehen in
[delivery/devops.md](delivery/devops.md). Befolge sie exakt. Insbesondere:
NIEMALS autonom nach prod deployen. Datei noch nicht vorhanden? Lege sie
mit dem Skill `setup-devops` an.

## Tech Stack

Sprachen, Frameworks, Kommandos, Konventionen und das Glossar stehen in
[delivery/stack.md](delivery/stack.md). Befolge sie exakt. Datei noch
nicht vorhanden? Lege sie mit dem Skill `setup-stack` an.

## Ideen

Der Worker schlägt einmal pro Tag genau eine neue Idee für dieses Repo
vor und legt sie als .md-Datei in [delivery/idea/](delivery/idea) ab;
umgesetzte Ideen liegen in `delivery/idea/done/`. Die inhaltliche
Richtung dafür steht — falls vorhanden — in
[delivery/idea-direction.md](delivery/idea-direction.md) und wird vom
Nutzer gepflegt (Skill `setup-idea-direction`). Ohne diese Datei schlägt
der Worker frei vor.

## Business Requirements

Ein Dokument mit vielen Business Requirements (was die App tun soll,
nicht wie) legt der Betreiber als .md-Datei in
[delivery/business-requirements/](delivery/business-requirements) ab
(Task-Typ "Business Requirements", req-060). Jedes Business Requirement
ist darin eine Überschrift, am besten mit einer Kennung am Anfang
(`## BR-001 Einkaufsliste anlegen`); ohne Kennung zählt der
Überschriftentext, Unterüberschriften gehören dazu. Der Worker schreibt
daraus höchstens einmal am Tag die nächsten 10 offenen Business
Requirements als Entwürfe nach `delivery/requirements/draft/`, wo sie
auf die Freigabe warten; Annahmen stehen sichtbar im Entwurf. Was
bearbeitet ist, liest er an den Entwürfen ab (und an Notizen in
`delivery/business-requirements/schon-gebaut/` für Gebautes). Der Task
hat ein eigenes Wochenkontingent und ändert keinen Code.

Seit req-070 ist jedes Business Requirement am besten eine eigene Datei
in Postfächern wie bei den Requirements
(`delivery/business-requirements/{draft,ready,planning,in-progress,done,failed}/`).
Dort ist der Ordner der Fortschritt: Der Worker verarbeitet `ready/`
(und Liegengebliebenes in `in-progress/`), legt die Datei mit dem
Entwurf nach `done/` oder bei Scheitern nach `failed/`; ein gelöschter
Entwurf öffnet sie nicht wieder. Sammeldokumente direkt im Ordner
funktionieren weiter wie oben. Anlegen und einmaliges Aufteilen eines
Sammeldokuments: Skill `capture-business-requirements`.

Der Task-Typ "Abhängigkeiten" (req-072, kommt ausgeschaltet an) prüft
einmal am Tag je Repo `baut_auf` der Dateien in `ready/` und legt die,
deren Grundlagen in `planning/` oder `done/` liegen, nach `planning/` —
dem Eingang des Planers (req-073). Er ergänzt `baut_auf`, entfernt nie
etwas und schreibt nur Business-Requirement-Dateien.

Der Task-Typ "Planer" (req-073, kommt ausgeschaltet an) übergibt die
Business Requirements aus `planning/` ohne Rückfrage: je eines ein
Requirement direkt in `delivery/requirements/ready/`, die Datei nach
`done/` (bei Scheitern `failed/`). Eine Grundlage bekommt immer die
kleinere Nummer als das, was darauf aufbaut — so baut der Worker sie
zuerst. Liegen schon so viele unbearbeitete Requirements in `ready/`,
wie das Vorzugslimit in den Einstellungen erlaubt (Startwert 5), wartet
er. Er ändert keinen Code.

## Feedback

Der Betreiber hinterlässt Eindrücke zu dieser App als .md-Datei in
`delivery/feedback/ready/` (Task-Typ "Feedback", req-043). Ein Feedback
ist freier Text: Es schildert einen Eindruck, schreibt aber NICHT vor,
was zu tun ist.

Der Worker liest es und entscheidet selbst, was daraus wird — ein
Requirement, ein Bug, eine Ergänzung der Vision, eine Notiz oder
nichts. Er ändert dabei keinen Code: Ein Feedback erzeugt höchstens
Arbeit für später. Danach wandert die Datei nach
`delivery/feedback/done/`.

## Feedback analysieren (RSI)

Gibt der Betreiber einen Eindruck zu dieser App, der noch keine fertige
Diagnose ist ("der Chat ist mühsam"), macht der Skill `analyze-feedback`
daraus eine belegte Analyse und legt sie in `delivery/analyze-feedback/` ab.

Die Analyse sucht das **Muster hinter dem Einzelfall**: Was im Repo
spricht dafür, hat es eine gemeinsame Ursache, ist es schon einmal
aufgefallen. Sie endet mit Kandidaten — was man tun könnte —, aber
ausdrücklich **ohne Requirement**.

Der zweite Schritt gehört dem Betreiber: Er entscheidet, welcher
Kandidat etwas wird, und nimmt dafür `capture-requirement` mit der
Analyse als Ausgangsmaterial. Zwischen Analyse und Requirement steht
seine Entscheidung — das ist der Zweck der Trennung, keine Umständlichkeit.

Eine Analyse darf eine frühere fortschreiben (`basiert_auf: af-NNN`).
Dann gehört dazu, ob die damaligen Kandidaten gewirkt haben.

## Areas

Geschäftsfunktions-Bereiche der App, zur Einordnung von Requirements.
Ein Requirement gehört in genau eine Area. Neue Areas werden hier
ergänzt.

- Noch keine Area definiert — die erste entsteht mit dem ersten
  Requirement.
