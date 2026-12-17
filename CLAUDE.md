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

## Handbuch (guide/)

Was diese App aus Sicht des Nutzers können soll, steht im Handbuch in
[guide/](guide). Der Ordner gehört dem Betreiber; der Worker liest ihn
und schreibt nie hinein. Die Regeln, der Aufbau einer Seite und die
Obergrenzen stehen in [guide/README.md](guide/README.md) — sie gilt,
nicht eine Kopie davon.

Je Fähigkeit eine Seite `guide/<kapitel>/page.md` mit festen
Überschriften, dazu die Bildschirm-Attrappen unter
`guide/<kapitel>/screens/`. [guide/map.md](guide/map.md) ist die
Landkarte: eine Zeile je Fähigkeit.

Im Frontmatter jeder Seite steht `status`, und **nur der Betreiber
setzt ihn**: `draft` heißt „ich arbeite noch daran" — der Worker rührt
die Seite nicht an; `ready` heißt „bau das". Einen Wert „gebaut" gibt
es nicht: die Ansicht leitet ihn aus dem Git-Vergleich gegen den
Commit ab, aus dem der Worker die Seite zuletzt gebaut hat. Darum muss
nichts in eine Datei des Betreibers schreiben.

Aus einer Seite auf `ready` macht der Worker Requirements (Task-Typ
"Handbuch", req-077, kommt ausgeschaltet an): je Lauf eine Seite, die
vom gebauten Stand abweicht, je Punkt unter `## So funktioniert es` ein
Requirement mit `guide: <kapitel>` im Frontmatter, direkt nach
`delivery/requirements/ready/`. Ist die Seite schon gebaut, nur für den
Unterschied. Aus welchem Commit er eine Seite gebaut hat, vermerkt er in
seiner eigenen Datei `delivery/guide-built.json` — nie in `guide/`.

Ausgeliefert wird je Seite, nicht je Requirement (req-074): Ein
Requirement mit `guide:` wird gepusht und nur mit den betroffenen Tests
geprüft. `[skip ci]` bekommt ein Push nur, wenn er ausschließlich
Verwaltungsdateien unter `delivery/` trägt (bug-056) — GitHub liest es
für den ganzen Push, und Code soll immer in dev ankommen. Ist das letzte der
Seite fertig, läuft einmal die volle Suite und danach EIN Deploy (über
`workflow_dispatch`, sonst über einen Push; der Verlauf nennt dann, was
dem Repo fehlt). Was fertig, aber noch nicht ausgeliefert ist, führt
der Worker in `delivery/guide-pending.json`. Ist die Suite am Ende rot,
gehen alle Requirements der Seite zurück nach `ready/`, die Kriterien
bleiben abgehakt. Requirements ohne Seite und Bugs deployen weiter sofort.

Auch der Nachweis in dev läuft je Seite (req-075): Ein Requirement mit
`guide:` und `LAUFZEITVERHALTEN: ja` wird nicht einzeln nachgewiesen;
seine .md bleibt in `in-progress/` (und steht in `guide-pending.json`),
bis die Seite deployt ist. Danach weist EIN Lauf alle wartenden
Requirements der Seite nach und spielt dabei die `## Beispiele` der
Handbuchseite durch; der Verlauf nennt je Requirement, was festgestellt
wurde. Misslingt eines, geht nur dieses nach `failed/`; antwortet dev
nicht oder liefert es den Stand des Sammel-Deploys nicht aus, gehen alle
wartenden der Seite nach `failed/`. „ohne Zugang" zählt als erbracht.

Die Skills dazu: `write-guide` schreibt und pflegt eine Kapitelseite,
`write-mockup` baut die Attrappen, `publish-guide` richtet die
Veröffentlichung als Website ein.

Der Weg über Business-Requirement-Dokumente (req-060, req-064, req-065,
req-070) und die Task-Typen „Business Requirements", „Abhängigkeiten"
(req-072) und „Planer" (req-073) ist zurückgebaut — das Handbuch tritt
an seine Stelle.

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

Vor jedem Nachweis — je Requirement wie je Handbuchseite — prüft der
Worker dessen Voraussetzungen (req-080): eine dev-URL in
`delivery/devops.md`, eine antwortende dev-Umgebung und, verlangt die App
auf `/api/health` eine Anmeldung, einen Weg dahinter (Schlüssel
`DEV_PROOF_KEY` beim Worker UND Abschnitt „Nachweis-Zugang" in der
`devops.md` des Repos). Fehlt etwas, beginnt kein Nachweis-Lauf: Urteil
„ohne Zugang", die Requirements gehen nach `done/`, der Verlauf nennt jede
fehlende Voraussetzung einzeln. Antwortet dev nicht oder liefert es
nachweislich einen älteren Stand, bleibt es bei `failed/`. Meldet dev
seinen Stand nicht, läuft der Nachweis ohne Warten auf den Deploy, und der
Verlauf vermerkt, dass der Stand nicht bestätigt ist.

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
  req-073, req-074, req-075, req-077, req-080)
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
