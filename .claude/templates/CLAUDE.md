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

## Handbuch (guide/)

Was diese App aus Sicht des Nutzers können soll, steht im Handbuch in
[guide/](guide). Der Ordner gehört dem Betreiber; der Worker liest ihn
und schreibt nie hinein. Die Regeln, der Aufbau einer Seite und die
Obergrenzen stehen in [guide/README.md](guide/README.md).

Je Fähigkeit eine Seite `guide/<kapitel>/page.md` mit festen
Überschriften, dazu die Bildschirm-Attrappen unter
`guide/<kapitel>/screens/`. [guide/map.md](guide/map.md) ist die
Landkarte: eine Zeile je Fähigkeit.

Im Frontmatter jeder Seite steht `status`, und **nur der Betreiber
setzt ihn**: `draft` heißt „ich arbeite noch daran" — der Worker rührt
die Seite nicht an; `ready` heißt „bau das". Einen Wert „gebaut" gibt
es nicht: er wird aus dem Git-Vergleich abgeleitet.

Aus einer Seite auf `ready` macht der Worker Requirements (Task-Typ
"Handbuch", req-077, kommt ausgeschaltet an): je Lauf eine Seite, die
vom gebauten Stand abweicht, je Punkt unter `## So funktioniert es` ein
Requirement mit `guide: <kapitel>` im Frontmatter, direkt nach
`delivery/requirements/ready/`. Ist die Seite schon gebaut, nur für den
Unterschied. Aus welchem Commit er eine Seite gebaut hat, vermerkt er in
seiner eigenen Datei `delivery/guide-built.json` — nie in `guide/`.

Die Skills dazu: `write-guide` schreibt und pflegt eine Kapitelseite,
`write-mockup` baut die Attrappen, `publish-guide` richtet die
Veröffentlichung als Website ein.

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

- Noch keine Area definiert — die erste entsteht mit dem ersten
  Requirement.
