---
id: req-079
title: Dringendes zuerst über alle Repos, und die Warteliste zeigt die echte Folge
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-16
changes: bug-008, bug-025
---

# Ziel (Warum)

Meldet jemand einen Fehler in einem meiner hinteren Repos, wartet er
heute, bis in allen Repos davor alles erledigt ist — auch Doku und
Ideen. Ein Fehler ist aber überall dringender als eine Idee irgendwo.
Ich will, dass alle Fehler aus allen Repos zuerst drankommen.

Und die Warteliste soll mir sagen, was wirklich passiert: Heute zeigt
sie eine andere Reihenfolge, als der Worker arbeitet.

# Funktion (Was)

Die Dringlichkeit der Aufgabenart entscheidet zuerst, die Priorität des
Repos erst danach. Der Worker arbeitet die Fehler aller Repos ab — in
der Reihenfolge der Repo-Prioritäten —, und erst wenn kein Repo mehr
einen offenen Fehler hat, beginnt er mit der nächsten Aufgabenart. So
geht es Stufe für Stufe, in der Reihenfolge, die im Menüpunkt Tasks
eingestellt ist.

Eine Aufgabenart ohne Dateiwarteschlange gilt für ein Repo als erledigt,
sobald sie dort heute schon lief.

Sobald irgendein Lauf fertig ist, wird die Folge vollständig neu
gebildet. Ein gerade gemeldeter Fehler steht dann sofort vor allem, was
weniger dringend ist. Laufen zwei Läufe gleichzeitig, tut das jeder für
sich, sobald er fertig ist.

Zwei Läufe bearbeiten nie dasselbe Repo. Sind in der aktuellen Stufe nur
noch belegte Repos übrig, beginnt der freie Lauf mit der nächsten Stufe,
statt zu warten.

Die Warteliste unter Aktivität zeigt genau diese Folge, Position für
Position: bei Fehlern und Requirements jeden wartenden Eintrag, bei den
übrigen Aufgabenarten nur ihren jeweils nächsten Lauf.

# Abnahmekriterien

- [x] Gegeben Repo „appbaua" (Priorität 1) ohne offene Dateien und Repo
      „knipsa" (Priorität 2) mit einem offenen Fehler, wenn der Worker
      plant, dann ist der Fehler aus „knipsa" der erste Schritt.
- [x] Gegeben „appbaua" hat ein offenes Requirement und „knipsa" einen
      offenen Fehler, wenn der Worker plant, dann steht der Fehler aus
      „knipsa" vor dem Requirement aus „appbaua".
- [x] Gegeben drei Repos mit je einem offenen Fehler, wenn der Worker
      plant, dann stehen die drei Fehler in der Reihenfolge der
      Repo-Prioritäten an den ersten drei Stellen.
- [x] Gegeben kein Repo hat mehr einen offenen Fehler und zwei Repos
      haben offene Requirements, wenn der Worker plant, dann ist der
      erste Schritt ein Requirement.
- [x] Gegeben die Aufgabenart „Code-Review" lief heute für „appbaua"
      schon, wenn der Worker plant, dann enthält die Folge keinen
      weiteren Code-Review für „appbaua".
- [ ] Gegeben ein Lauf wird fertig und zwischenzeitlich wurde ein Fehler
      in „wegfara" gemeldet, wenn der Worker den nächsten Schritt wählt,
      dann ist es dieser Fehler — und nicht ein Requirement, das vorher
      schon geplant war.
- [ ] Gegeben zwei Läufe gleichzeitig, wenn der erste fertig wird, dann
      bildet er die Folge neu, während der zweite weiterläuft.
- [ ] Gegeben in der Fehler-Stufe ist nur noch „ischenka" offen und
      „ischenka" wird gerade von einem Lauf bearbeitet, wenn ein zweiter
      Lauf frei wird, dann beginnt er mit einem Requirement.
- [ ] Gegeben zwei Läufe gleichzeitig, wenn ich die Aktivität ansehe,
      dann bearbeiten sie zwei verschiedene Repos.
- [ ] Gegeben „knipsa" hat zwei offene Fehler und „wegfara" einen, wenn
      ich die Warteliste ansehe, dann stehen dort drei Einträge mit den
      Positionen 1, 2 und 3 in dieser Reihenfolge.
- [ ] Gegeben die Aufgabenart „Doku" ist für fünf Repos fällig, wenn ich
      die Warteliste ansehe, dann steht „Doku" dort mit genau einem
      Eintrag.
- [ ] Gegeben ein Lauf wird fertig, wenn ich die Warteliste danach
      ansehe, dann zeigt sie die neu gebildete Folge, ohne dass ich die
      Seite neu lade.
- [ ] Gegeben irgendein Stand der Warteliste, wenn ich sie mit dem
      vergleiche, was der Worker als Nächstes tut, dann passiert NICHT,
      dass die Liste eine andere Reihenfolge zeigt als die, in der
      gearbeitet wird.
- [ ] Gegeben ein Repo ist abgeschaltet, wenn der Worker plant, dann
      passiert NICHT, dass eine seiner Dateien in der Folge oder in der
      Warteliste auftaucht.

# Constraints

- Zwei gleichzeitige Läufe dürfen nie dasselbe Repo bearbeiten — sie
  teilten sich dessen Arbeitskopie und Branch.
- Die Reihenfolge der Aufgabenarten ist die im Menüpunkt Tasks
  eingestellte, die der Repos die in der Repo-Liste eingestellte. Dieses
  Requirement ändert keine der beiden Einstellungen.
- Diese Stufung ersetzt die mit bug-008 eingeführte Reihenfolge (Repo
  außen, Aufgabenart innen) vollständig. Es entsteht keine zweite
  Planung daneben.
- Die mit bug-025 eingeführte Regel, dass Aufgabenarten ohne
  Dateiwarteschlange gar nicht in der Warteliste stehen, wird hiermit
  aufgehoben: Sie stehen dort, aber nur mit ihrem nächsten Lauf.

# Out of Scope

- Eine Notbremse gegen Verhungern: Solange irgendein Repo einen offenen
  Fehler hat, kommt bewusst kein Requirement dran. Das ist gewollt.
- Eine Änderung an den Zeitfenstern der Aufgabenarten.
- Eine Änderung daran, wie viele Läufe gleichzeitig erlaubt sind.
- Eine Umsortierung der Repo-Liste oder der Aufgabenarten durch den
  Worker selbst.
