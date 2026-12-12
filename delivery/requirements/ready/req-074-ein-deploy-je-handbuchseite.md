---
id: req-074
title: Ein Deploy je Handbuchseite statt je Requirement
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-11
---

# Ziel (Warum)

Heute kostet jedes einzelne Requirement einen vollen Deploy mit voller
Test-Suite. Bei Ischenka gemessen, 25 Stunden:

| | |
|---|---|
| Deploy-Läufe | **14** |
| Dauer je Lauf | **37–42 Minuten** |
| Testlaufzeit für einen Tag Arbeit | **rund 9 Stunden** |

Das ist der Grund, warum eine kleine Änderung eine Stunde dauert. Die
Zeit liegt nicht im Bauen, sondern im Wiederholen derselben Prüfung:
`test: 37 min / deploy: 0 min` (af-005).

Ich will, dass alles, was zu EINER Handbuchseite gehört, gemeinsam
bereitgestellt wird — eine Suite, ein Deploy für die ganze Seite. Die
Seite ist die Einheit, in der ich denke und abnehme; sie soll auch die
Einheit sein, in der ausgeliefert wird.

# Funktion (Was)

Der Worker pusht weiter nach jedem fertigen Requirement, damit nach
einem Abbruch nichts verloren ist. Aber dieser Push löst KEINEN Deploy
mehr aus.

Beim Bauen eines einzelnen Requirements prüft er nur die Tests, die von
seiner Änderung betroffen sind — nicht die ganze Suite.

Sind alle Requirements einer Handbuchseite fertig, läuft einmal die
vollständige Suite, und danach löst er EINEN Deploy für die ganze Seite
aus.

Requirements ohne Handbuchseite — von Hand geschriebene, aus einer Idee
entstandene, aus einem Feedback — verhalten sich wie heute: jedes löst
seinen eigenen Deploy aus.

Ist die vollständige Suite rot, gehen alle Requirements der Seite zurück
nach `ready/` — nicht nach `failed/`. Der nächste Lauf findet ihre
Kriterien abgehakt vor und arbeitet nur das Rote nach.

# Abnahmekriterien

- [ ] Gegeben der Worker hat req-201 mit `guide: bestellen`
      fertiggebaut und zwei weitere der Seite warten noch, wenn er
      pusht, dann ist der Commit auf `dev` und es läuft KEIN Deploy an.

- [ ] Gegeben dasselbe, wenn er req-201 baut, dann läuft NICHT die
      vollständige Test-Suite, sondern nur die von der Änderung
      betroffenen Tests.

- [ ] Gegeben req-201, req-202 und req-203 tragen alle
      `guide: bestellen` und zwei sind fertig, wenn der Worker req-203
      fertigstellt, dann läuft die vollständige Test-Suite genau EINMAL.

- [ ] Gegeben dasselbe und die Suite ist grün, wenn sie durch ist, dann
      löst der Worker genau EINEN Deploy aus, und der Verlauf nennt alle
      drei Requirements und die Seite.

- [ ] Gegeben req-201 und req-202 tragen `guide: bestellen` und req-203
      wartet noch in `ready/`, wenn der Worker die Runde verlässt, dann
      löst er KEINEN Deploy aus und der Verlauf nennt die Seite als
      unvollständig.

- [ ] Gegeben alle drei Requirements der Seite "bestellen" sind fertig
      und die vollständige Suite ist rot, wenn der Worker das
      feststellt, dann liegen alle drei .md in `ready/` und KEINE in
      `failed/`.

- [ ] Gegeben dasselbe, wenn der nächste Lauf req-201 aufnimmt, dann
      findet er dessen erfüllte Abnahmekriterien noch abgehakt vor.

- [ ] Gegeben ein von Hand geschriebenes Requirement OHNE Feld `guide:`,
      wenn der Worker es fertigstellt, dann deployt er es sofort und
      wartet NICHT auf eine Seite.

- [ ] Gegeben ein Bug statt eines Requirements, wenn der Worker ihn
      fertigstellt, dann deployt er ihn sofort und wartet NICHT auf eine
      Seite.

- [ ] Gegeben zwei Repos laufen gleichzeitig und in beiden werden
      Requirements einer Seite fertig, wenn eines seine Seite
      vollendet, dann deployt NUR dieses Repo.

- [ ] Gegeben ein Repo, dessen Deploy-Workflow keinen Auslöser für den
      Worker hat, wenn eine Seite vollständig ist, dann bleibt sie NICHT
      stillschweigend liegen — der Verlauf nennt das Repo und was fehlt.

# Constraints

- **Die Zugehörigkeit steht im Frontmatter der Requirements**
  (`guide: <kapitel>`, aus req-077). Ohne dieses Feld kann der Worker
  nicht wissen, was zusammengehört — req-077 muss vorher gebaut sein.

- **Der Nachweis in dev bleibt in diesem Paket unverändert je
  Requirement.** Er braucht einen ausgelieferten Stand, und die .md muss
  bis dahin in `in-progress/` liegen, sonst gilt ein Requirement als
  fertig, bevor es nachgewiesen ist (`lib/execute-step.ts:1268`). Ein
  Requirement mit `LAUFZEITVERHALTEN: ja` löst darum weiter seinen
  eigenen Deploy aus und wartet nicht auf die Seite. Das
  zusammenzuführen ist req-075.

- **Die Repos können den Sammel-Deploy heute nicht alle auslösen.**
  Geprüft am 11.12.2026: Ischenkas `deploy-dev.yml` hat
  `workflow_dispatch`, Mitdenkas `deploy.yml` und appbauas `deploy.yml`
  haben KEINEN. Wo er fehlt, kann der Worker einen Deploy nicht von Hand
  starten — er braucht dann einen Push, der ihn auslöst. Das Paket muss
  mit beiden Fällen umgehen oder den fehlenden Auslöser im Repo
  ergänzen.

- Ischenkas Deploy-Workflow ignoriert Pushes, die nur `delivery/**`
  ändern (`paths-ignore`). Der Weg, einen Push ohne Deploy zu machen,
  darf sich darauf nicht verlassen — bei anderen Repos fehlt das.

- Die betroffenen Tests müssen abgeleitet werden, nicht geraten: Vitest
  kann dem Import-Graphen von geänderten Dateien folgen. Ein Test, der
  nur indirekt betroffen ist, darf nicht übersehen werden.

- Mehrere Repos laufen parallel (`max_parallel` 2, eine Runde pro Repo).
  Der Durchgang plant neu, während Läufe gehen (bug-046): ein Repo kann
  mitten im Durchgang neue Arbeit bekommen. Die Zuordnung gehört je Repo
  und darf Repos nicht vermischen.

- Bricht ein Lauf zwischen Push und Deploy ab, dürfen die fertigen
  Requirements nicht als nie-deployt verloren gehen. Der nächste Lauf
  dieses Repos muss sie finden.

# Out of Scope

- **Ein Nachweis je Seite.** Das ist req-075. Hier bleibt der Nachweis,
  wie er ist.

- **Smoke-Tests als eigene Testdateien im Repo.** Playwright-E2E-Tests,
  die bei jedem Deploy wieder laufen, gibt es hier noch nicht
  (`delivery/stack.md`). Was nach dem Deploy geprüft wird, ist der
  Nachweis in dev — und der wird in req-075 auf die Seite gebündelt.

- **Die Paketgröße einstellbar machen.** Nicht mehr nötig: Die Seite
  bestimmt die Größe, es gibt keine Zahl einzustellen. Der frühere
  req-076 ist damit verworfen.

- Prod. Es geht ausschließlich um dev; die Promotion nach prod bleibt
  unverändert das Human-Gate aus `delivery/devops.md`.

- Den Nachweis vom „fertig" entkoppeln (af-005 Kandidat 3). Der Nachweis
  entscheidet weiter, ob ein Requirement fertig ist.

- Je Repo entscheiden, welche Suite die wirksame ist (af-005 Kandidat 4).
