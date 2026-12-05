---
id: af-002
app: appbaua
created: 2026-12-02
---

# Der Eindruck

> Abseits af-001: Was würdest du empfehlen, was wir an der App appbaua
> verbessern sollten? Sei kritisch und überlege gut.

**Hinweis zur Herkunft:** Anders als bei af-001 ist der Eindruck hier
nicht der des Betreibers. Er hat um eine Einschätzung gebeten, also ist
die Quelle diesmal die Analyse selbst. Das ändert die Beweislast: Ohne
eine Beobachtung, der nachzugehen wäre, zählt nur, was sich zählen
lässt. Alles unten ist gemessen; was ich nicht messen konnte, steht
unter „Was dagegen spricht".

# Was ich gefunden habe

## 1. 18 Ideen, vier Monate, null umgesetzt

```
delivery/idea/        18 offene Ideen
delivery/idea/done/    0 umgesetzte
älteste:              27.07.2026 (vier Monate alt)
Ideen-Läufe (90 Tage): 71
```

Der Worker schlägt seit Monaten täglich eine Idee vor. Es ist **nie
eine umgesetzt worden** — nicht eine einzige in der gesamten Laufzeit
des Projekts.

Darunter ist `worker-koerper-selbsttest-und-rueckfallebene.md` vom
26.09., die den Befund aus af-001 bereits benannte („Das Gate prüft,
was der Worker denkt — nicht, womit er arbeitet"). Sie lag zehn Wochen,
während drei weitere Bugs desselben Musters entstanden.

**Das ist der teuerste Befund dieser Analyse.** 71 Läufe sind nicht das
Problem — das Problem ist, dass der Worker eine Halde produziert, die
niemand abträgt, und dabei auf Material sitzt, das Probleme vorhergesagt
hat, die später teuer wurden.

## 2. Ein Requirement erzeugte 13 Folgebugs

Bugs mit Requirement-Bezug, nach Verursacher:

| Requirement | Folgebugs |
|---|---|
| req-040 (Chat je Repo) | **13** |
| req-006 (Echte Ausführung) | 6 |
| req-029 (Rate-Limit-Pause) | 3 |
| req-022, req-019 | je 2 |
| alle übrigen | je 0–1 |

Insgesamt: **43 Bugs auf 51 Requirements** — 0,84 Bugs je Requirement.

**Meine erste Hypothese war falsch.** Ich hatte vermutet, die
bug-trächtigen Requirements seien zu groß. Die Zahlen widerlegen das:

```
req-047: 12 Kriterien,  99 Zeilen →  0 Folgebugs
req-040: 15 Kriterien, 110 Zeilen → 13 Folgebugs
req-029:  6 Kriterien,  75 Zeilen →  3 Folgebugs
```

Was die drei Bug-Träger wirklich teilen: **Ihre Kriterien beschreiben
Verhalten in einer laufenden Umgebung** — ein Chat mit echten
Claude-Sitzungen, ein Worker, der echte Läufe macht, ein Rate-Limit,
das echt eintritt. Was null Folgebugs hatte, ist Logik, die sich im
Test nachbilden lässt.

Die Testabdeckung ist dabei nicht das Problem: **98 Testdateien auf
153 Quelldateien**, 1552 Tests. Das ist solide. Sie prüfen nur, was
sich nachbilden lässt — und genau dort entstehen keine Bugs. Mehr
Tests derselben Art würden daran nichts ändern.

## 3. Wiederkehrende Aufgaben: hoher Aufwand, unklarer Ertrag

90-Tage-Bilanz der Läufe:

| Task-Typ | Läufe | Ergebnis |
|---|---|---|
| Requirements | 508 | — |
| Bugs | 366 | — |
| Code-Review | 81 | 18 Berichte abgelegt |
| Security | 78 | 17 Berichte abgelegt |
| Ideen | 71 | 18 Ideen, **0 umgesetzt** |
| Log-Analyse | 34 | — |
| Feedback | 9 | — |

**230 Läufe** entfielen auf Code-Review, Security und Ideen — gut ein
Fünftel aller Läufe. Sie erzeugten 53 Dokumente.

Was daraus wurde, lässt sich für Ideen eindeutig sagen (nichts). Für
Code-Review und Security konnte ich es **nicht feststellen**: Es gibt
keine Verbindung zwischen einem Bericht und dem, was daraufhin
geschah. Ein Bericht wird abgelegt; ob ihn je jemand gelesen hat, steht
nirgends.

## 4. Neun Bugs ohne Zuordnung — aber fast alle aus der Frühzeit

Von 42 Bugs in `done/` tragen **neun keinen Requirement-Bezug**:

```
bug-001, -002, -003, -004, -005, -008, -014   (Frühzeit)
bug-026  Rechner an der Speichergrenze
bug-042  Chat-Verlauf scrollt seitlich
```

**Dieser Befund ist schwächer, als er zunächst aussah.** Sieben der
neun stammen aus der Frühzeit des Projekts, als die Konvention
offenbar noch nicht bestand. Von den jüngeren beiden ist der fehlende
Bezug bei bug-026 sachlich richtig (es geht um den Rechner, nicht um
eine Funktion), und bug-042 wäre zuordenbar gewesen.

Es bleibt also **ein** Fall in jüngerer Zeit. Die Konvention greift
im Wesentlichen — sie ist nur nirgends festgehalten.

# Das Muster

**Das Projekt erzeugt mehr Befunde, als es verarbeitet — und es prüft
vor allem das, was leicht zu prüfen ist.**

Beides hat dieselbe Form: Der Worker ist gut darin, Arbeit zu
produzieren (Ideen, Berichte, Tests), und es fehlt der Schritt, der
daraus Entscheidungen macht. 18 Ideen ohne Entscheidung, 35 Berichte
ohne nachweisbare Folge, 1552 Tests, die neben den Stellen stehen, an
denen Bugs entstehen.

Es ist kein Qualitätsproblem. Es ist ein **Verwertungsproblem**.

# Was dagegen spricht

**Die Ideen-Halde ist vielleicht kein Fehler, sondern eine Entscheidung.**
Es kann sein, dass der Betreiber sie bewusst liegen lässt — als Vorrat,
nicht als Rückstand. Eine Idee vom 10.10. heißt sogar
`ideen-halde-entscheidung-statt-ablage.md`, der Worker hat das Problem
also selbst erkannt. Dass nie eine umgesetzt wurde, könnte schlicht
heißen: Es gab Dringenderes, und das war richtig so. **Diesen Befund
kann nur der Betreiber entscheiden, nicht ich.**

**Die 13 Folgebugs von req-040 sind erklärbar, ohne dass etwas falsch
lief.** Der Chat war das erste Stück, das der Betreiber *täglich selbst
benutzt* hat. Ein Feature, das benutzt wird, zeigt Fehler; eines, das
nur läuft, nicht. Die 13 Bugs könnten also nicht Qualitätsmangel sein,
sondern die Folge von Aufmerksamkeit. Dafür spricht, dass alle 13
innerhalb von vier Wochen entstanden — in genau der Zeit, in der er den
Chat einrichtete und benutzte.

**Gegen meinen eigenen Befund 3:** Dass ich den Nutzen von
Code-Review und Security nicht messen konnte, heißt nicht, dass es
keinen gibt. Ein Security-Lauf, der nichts findet, ist ein gutes
Ergebnis und hinterlässt zu Recht keine Spur. Ich habe hier eine
Lücke in der Nachvollziehbarkeit gemessen, nicht eine im Nutzen — das
ist ein Unterschied, und ich kann ihn nicht auflösen.

**Und gegen die Analyse insgesamt:** Der Betreiber hat nach einer
Empfehlung gefragt, nicht nach einem Problem. Es ist möglich, dass das
Projekt in gutem Zustand ist und die Befunde oben die normale Reibung
eines wachsenden Systems beschreiben. 50 Requirements in neun Monaten
mit 42 Bugs ist keine auffällige Quote.

# Kandidaten

## 1. Ideen bekommen eine Entscheidung, keinen Ablageort

- **Ändert:** Eine Idee bleibt nicht liegen, bis jemand zufällig
  hinsieht. Sie wird — nach einer festen Frist oder beim Vorschlag der
  nächsten — dem Betreiber vorgelegt: umsetzen, verwerfen oder
  vertagen. Verworfene Ideen verschwinden mit Begründung; vertagte
  kommen wieder.
- **Adressiert:** Befund 1 (18 Ideen, null Entscheidungen, eine davon
  sagte af-001 voraus).
- **Löst nicht:** Die 18, die schon liegen. Die müssten einmal von
  Hand durchgegangen werden — danach greift der Mechanismus.

## 2. Prüfen, was wirklich läuft, nicht nur was sich nachbilden lässt

- **Ändert:** Die Abnahme eines Requirements, dessen Kriterien
  Laufzeitverhalten beschreiben, verlangt einen Nachweis **aus der
  laufenden dev-Umgebung** — nicht nur grüne Tests. Für Chat, Worker
  und Rate-Limit-Verhalten wäre das der Unterschied zwischen „der Test
  sagt, es geht" und „es geht".
- **Adressiert:** Befund 2 (13 + 6 + 3 Folgebugs, alle bei
  Requirements mit Laufzeitverhalten).
- **Löst nicht:** Requirements, deren Verhalten sich nur unter echter
  Last zeigt (Rate-Limit, Speichermangel). Dafür bräuchte es mehr als
  eine Abnahme.

## 3. Jeder Bug wird einem Requirement zugeordnet

- **Ändert:** Der Requirement-Bezug wird zur festgehaltenen
  Konvention, statt informell weiterzuleben. Heute hält sie sich von
  selbst — in jüngerer Zeit fehlt der Bezug nur einmal zu Unrecht
  (bug-042) —, aber sie steht nirgends geschrieben und kann jederzeit
  erodieren.
- **Adressiert:** Befund 4, und mittelbar die Nachvollziehbarkeit
  selbst: Befund 2 dieser Analyse ließ sich **nur deshalb** stellen,
  weil die meisten Bugs diesen Bezug tragen.
- **Löst nicht:** Bugs, die zu keinem Requirement gehören (ein Fehler
  im Zusammenspiel, eine Umgebungssache). Die bleiben ohne Bezug, und
  das ist richtig — es sollte nur die Ausnahme sein, nicht der
  Zufall.

## Verworfen: Berichte enden mit einer Entscheidung

Dieser Kandidat stand zunächst an dritter Stelle: Code-Review und
Security sollten festhalten, was aus ihrem Bericht wurde.

**Ich habe ihn verworfen, und zwar wegen meiner eigenen Gegenprobe.**
Dort steht, dass ich den Nutzen dieser Läufe nicht messen konnte — ein
Security-Lauf, der nichts findet, ist ein gutes Ergebnis und
hinterlässt zu Recht keine Spur. Ich würde also etwas ändern, dessen
Problem ich nur vermute. Das ist genau der Fehler, vor dem die
Gegenprobe schützen soll.

Bleibt es bei 230 Läufen ohne erkennbare Folge, lohnt die Frage
erneut — dann aber mit einem Beleg, den ich heute nicht habe.

# Empfehlung zur Reihenfolge

Auf ausdrückliche Nachfrage des Betreibers, welche drei umgesetzt
werden sollten:

| | Kandidat | Warum an dieser Stelle |
|---|---|---|
| 1 | Ideen entscheiden | Der einzige Befund mit belegtem Preis: zehn Wochen Verzögerung, in denen drei Bugs entstanden, die eine liegende Idee adressiert hätte |
| 2 | Laufzeit in dev prüfen | 22 der 43 Bugs stammen aus drei Requirements mit Laufzeitverhalten |
| 3 | Bugs zuordnen | Klein und billig; sichert, was heute von selbst funktioniert |

**Zu Kandidat 2 eine Einschränkung:** Mein Gegenargument (die 13
Chat-Bugs entstanden durch tägliche Benutzung, nicht durch Mangel)
könnte für req-040 zutreffen. Für req-006 und req-029 greift es
nicht — die wurden nicht täglich bedient, und trotzdem kamen neun
Bugs. Das spricht dafür, dass der Befund trägt, auch wenn req-040
ihn überzeichnet.

**Kandidat 3 ist der schwächste der drei** — die Konvention hält sich
derzeit von allein. Er steht in der Liste, weil er fast nichts kostet
und weil Befund 2 zeigt, was man verliert, wenn sie erodiert. Wer nur
zwei Dinge umsetzen will, lässt diesen weg.

**Was ich nicht empfehle:** Die Testabdeckung zu erhöhen. 98 von 153
Quelldateien sind abgedeckt; das Problem ist nicht die Menge, sondern
die Stelle.

# Nicht betrachtet

- **Alles aus af-001.** Der Betreiber hat ausdrücklich darum gebeten.
  Die dortigen Kandidaten laufen bereits (req-052, req-053, bug-043).
- **Die Netzwerkinstabilität des Beelink.** Eigene Ursache, und sie
  betrifft nicht die App, sondern den Rechner.
- **Ob 50 Requirements in neun Monaten viel oder wenig sind.** Dafür
  fehlt mir ein Vergleichsmaßstab, und ein erfundener wäre schlechter
  als keiner.
- **Die Oberfläche.** Der Betreiber benutzt sie täglich und hat dazu
  laufend Feedback gegeben — da wäre meine Einschätzung weniger wert
  als seine.
