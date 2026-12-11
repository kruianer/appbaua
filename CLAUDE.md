# appbaua

## Vision

The project's purpose and guiding principles are defined in
[delivery/vision.md](delivery/vision.md). When a requirement leaves a
gray area, decide it in line with those principles.

## DevOps

Deploy, environments, and promotion rules for this project are defined
in [delivery/devops.md](delivery/devops.md). Follow them exactly. In
particular: NEVER deploy to prod autonomously.

## Tech Stack

Languages, frameworks, commands, conventions, and the glossary for this
project are defined in [delivery/stack.md](delivery/stack.md). Follow
them exactly.

## Ideen

Der Worker schlägt einmal pro Tag genau eine neue Idee für dieses Repo
vor und legt sie als .md-Datei in [delivery/idea/](delivery/idea) ab;
umgesetzte Ideen liegen in `delivery/idea/done/`.

Eine Idee gibt der Betreiber frei, indem er sie nach `delivery/idea/ready/`
verschiebt (Task-Typ "Freigegebene Ideen", req-058). Der Worker macht
daraus ein Requirement in `delivery/requirements/draft/` — dort wartet es
auf die Freigabe wie ein von Hand geschriebenes — und legt die Idee nach
`delivery/idea/done/`. Widerspricht sie der Vision, entsteht keines und
die Idee wandert nach `delivery/idea/verworfen/`; ist sie längst gebaut,
entsteht ebenfalls keines und sie gilt als umgesetzt. Der Grund steht im
Verlauf. Die inhaltliche
Richtung dafür steht — falls vorhanden — in
[delivery/idea-direction.md](delivery/idea-direction.md) und wird vom
Nutzer gepflegt. Ohne diese Datei schlägt der Worker frei vor.

## Business Requirements

Ein Dokument mit vielen Business Requirements (was die App tun soll,
nicht wie) legt der Betreiber als .md-Datei in
[delivery/business-requirements/](delivery/business-requirements) ab
(Task-Typ "Business Requirements", req-060). Wie das Dokument aufgebaut
sein muss, steht in der README.md dieses Ordners; sie reist beim
Umstellen eines Repos auf den appbaua-Standard als einzige Datei aus
`delivery/` mit und ersetzt dort eine ältere Fassung (req-064). Der Worker schreibt
daraus je Lauf die nächsten 10 offenen Business
Requirements als Entwürfe nach `delivery/requirements/draft/`, wo sie
auf die Freigabe warten; Annahmen stehen sichtbar im Entwurf. Was
bearbeitet ist, liest er an den Entwürfen ab (und an Notizen in
`delivery/business-requirements/schon-gebaut/` für Gebautes). Der Task
hat ein eigenes Tempo — Läufe pro Woche und pro Tag, für alle Repos
gemeinsam in den Einstellungen (req-065) — und ändert keinen Code.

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

## Health

Woran man erkennt, dass diese App funktioniert, steht in
[delivery/health.md](delivery/health.md) (angelegt über den Skill
`setup-health`). Der Worker liest sie bei der Zustandsübersicht
(req-032) und prüft danach — was dort nicht steht, wird nicht geprüft.

## Security

Der Worker prüft dieses Repo höchstens einmal pro Tag auf Sicherheit
(Task-Typ "Security", req-014): Zugriff & Erreichbarkeit, Datenschutz &
Datenhaltung, Backup & Wiederherstellung, Abhängigkeiten & bekannte
Lücken. Das SOLL dafür steht — falls vorhanden — in
[delivery/security.md](delivery/security.md) (angelegt über den Skill
`setup-security`); ohne diese Datei prüft er nach allgemeinen
Best-Practices. Findet er etwas, legt er einen Bericht in
`delivery/security/` ab; findet er nichts, entsteht keine Datei. Der
Task ändert keinen Code.

## Doku-Site

Der Worker pflegt die Benutzer-Dokumentation dieses Repos höchstens
einmal pro Tag als mehrseitige Website (Task-Typ "Doku", req-016). Er
leitet den Inhalt aus `delivery/requirements/done/` und dem Code ab und
aktualisiert die Seiten unter `site/user-docs/` inkrementell — er baut
sie nicht bei jedem Lauf neu. Die Grundvorgaben (Ort der Design-Vorlage,
Deploy-Ziele für dev und prod) stehen — falls vorhanden — in
[delivery/doc-site.md](delivery/doc-site.md) (angelegt über den Skill
`setup-doc-site`). Ohne diese Datei bzw. ohne vorhandene Design-Vorlage
tut der Doku-Task nichts. Der Push auf `dev` löst den dev-Deploy aus;
nach prod geht die Doku nur über dasselbe Human-Gate wie der Code
(siehe [delivery/devops.md](delivery/devops.md)).

Vor dem Schreiben bebildert der Worker die Doku (req-017): er macht per
Playwright Screenshots der laufenden dev-Umgebung der App — die dev-URL
liest er aus dem `## Environments`-Abschnitt der
[delivery/devops.md](delivery/devops.md) des Repos — und legt sie unter
`site/user-docs/assets/screenshots/` ab, wo sie mit der Doku gepusht und
deployt werden. Screenshots werden nur gegen dev gemacht, nie gegen prod.
Ein fehlgeschlagener Screenshot bricht den Doku-Lauf NICHT ab: die Doku
entsteht ohne dieses Bild, und der Verlauf vermerkt die betroffene Seite.

## Nachweis in dev

Beschreiben die Abnahmekriterien eines Requirements, wie sich etwas im
laufenden Betrieb verhält, genügen grüne Tests nicht (req-059). Der
Arbeitslauf stuft das am Ende selbst ein (`LAUFZEITVERHALTEN: ja/nein`);
bei "ja" pusht der Worker den Stand nach `dev`, wartet, bis die dev-URL
aus [delivery/devops.md](delivery/devops.md) antwortet, und lässt das
Verhalten dort nachweisen — nie gegen prod. Was dabei festgestellt wurde,
steht im Verlauf, ohne Zugangsschlüssel und Passwörter. Gelingt der
Nachweis nicht oder ist dev nicht erreichbar, ist das Requirement nicht
fertig und landet in `failed/`. Bugs und reine Logik brauchen keinen
Nachweis.

Beschreibt ein Requirement, wie sich der Worker selbst verhält (seine
Läufe, Prüfungen, Pushes), stuft der Arbeitslauf `LAUFZEITVERHALTEN:
Worker` ein (bug-054): In dev läuft kein Worker, und der bauende Lauf
läuft noch mit der alten Fassung — ein Nachweis ist dort nicht möglich.
Das Requirement landet ohne Nachweis in `done/`; der Verlauf sagt
ausdrücklich, dass der Beleg am nächsten echten Lauf aussteht.

Hinter die Anmeldung kommt der Worker in dev über den Nachweis-Zugang
(bug-045, siehe [delivery/devops.md](delivery/devops.md)), und über
`/api/version` erfährt er, ob dev schon seinen Stand ausliefert. Was er
nicht prüfen kann, nennt er beim Namen; scheitert der Nachweis NUR am
fehlenden Zugang ("ohne Zugang"), ist das Requirement nicht fehlgeschlagen.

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

- **Worker-Steuerung** — Konfiguration und Kontrolle des autonomen
  Workers: welche Repos er bearbeitet, in welcher Reihenfolge, aktiv/
  inaktiv, Task-Typen mit Zeiten, Hauptschalter. (req-001, req-002,
  req-003, req-012, req-013, req-018, req-028, req-030, req-063,
  req-065)
- **Worker-Ausführung** — Laufzeitverhalten des Workers: das Durchgehen
  von Repos × Task-Typen, Protokollierung der Schritte und deren Anzeige.
  (req-004, req-014, req-015, req-016, req-017, req-019, req-020, req-021,
  req-022, req-025, req-026, req-027, req-029, req-055, req-057,
  req-058, req-059, req-060, req-061, req-062, req-070, req-072,
  req-073)
- **Zugang & Sicherheit** — Zugangsschutz und externe Erreichbarkeit der
  Worker-App: Anmeldung, Sitzungen, sicherer Zugang von außen, Übersicht
  der Geheimnisse auf dem Rechner. (req-023, req-024, req-031, req-056)
- **App-Überwachung** — Zustand der auf demselben Rechner betriebenen
  Apps: Prüfungen, Neustart auf Knopfdruck, Benachrichtigung bei Ausfall,
  Analyse der Logs. Betrifft fremde Apps, nicht den Worker selbst.
  (req-032, req-033, req-034, req-035)
- **Arbeitsplatz** — Die App als Ort, an dem der Betreiber selbst
  arbeitet: Aufbau der Navigation und der Chat, über den er mit Claude
  an einem Repo arbeitet. Betrifft nicht den autonomen Worker.
  (req-039, req-040)
