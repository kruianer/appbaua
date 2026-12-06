---
id: af-004
app: appbaua
created: 2026-12-06
---

# Der Eindruck

> Der Worker speziell für Mitdenker ist mittlerweile super extrem
> langsam. Wir haben Bugs, wo einfach die Formatierung des Buttons nicht
> passt, sollte eigentlich eine kleine CSS-Anpassung sein und das Ding
> rennt 1,5 bis 2 Stunden. [...] Wir machen kaum mehr irgendwelche
> Fortschritte, weil auch selbst winzigste Anpassungen, die früher 10
> Minuten gedauert haben, jetzt 2 Stunden dauern.

Dazu, beim Deployment:

> brauchen wir auch mehrere GitHub Runner, habe das Gefühl dass das
> Deployment oft wartet bis der Runner verfügbar ist.

# Was ich gefunden habe

## Die Dauer liegt fast vollständig in der Testsuite

Gemessen am ersten Mitdenka-Lauf nach req-067 (`bug-016-ipad-statusleiste`,
06.12. 15:13):

```
Gesamtlauf:    27 min
volle Suite:   22 min 20 s
```

**Die eigentliche Arbeit — Code lesen, Layout anpassen, Etappen-Tests —
brauchte fünf Minuten.** Der Rest ist Warten auf Tests.

Vorher lief diese Suite **viermal** je Paket: nach jedem der drei
Kriterien und zusätzlich im Test-Gate. Das sind 88 Minuten reine
Wartezeit und erklärt die beobachteten 1:25 und 2:05 bei bug-014
vollständig.

## Mitdenkas Suite ist 20× teurer je Testdatei als die der anderen Repos

| Repo | Testdateien | Suite-Dauer | je Datei |
|---|---|---|---|
| **Mitdenka** | 56 | **1325 s** | **23,7 s** |
| Wegfara | 466 | 308 s | 0,7 s |
| AppBaua | 135 | ca. 90 s | 0,7 s |

Wegfara hat **achtmal so viele Testdateien und ist viermal schneller.**
Es ist also keine Frage der Menge.

Die Ursache steht in Mitdenkas `vitest.config.ts`:

```js
// Jede Testdatei startet eine eigene PGlite-Datenbank; ohne Grenze startet vitest
// einen Prozess je Kern und sprengt den Speicher des Beelink (bug-002).
maxWorkers: 2,
```

Jede der 56 Dateien startet eine vollständige Postgres-Instanz (PGlite,
Postgres als WebAssembly). Zwei gleichzeitig, auf einer 12-Kern-Maschine.
Das ist der Flaschenhals.

## Es ist nicht langsamer geworden

| Tag | Mitdenka Schnitt | AppBaua Schnitt |
|---|---|---|
| 28.11. | 1:31 | — |
| 02.12. | 1:28 | 0:05 |
| 03.12. | 1:52 | 0:06 |
| 04.12. | 1:31 | 0:12 |
| 06.12. (vor req-067) | 1:17 | 0:14 |

**Mitdenka liegt seit mindestens dem 28. November bei 1,5 Stunden.** Der
Eindruck „früher 10 Minuten" trifft auf AppBaua und Wegfara zu, nicht auf
Mitdenka. Es fällt jetzt auf, weil mehr Mitdenka-Pakete durchlaufen.

## Zu den Runnern: es gibt bereits einen je Repo

Auf dem Beelink laufen **elf** GitHub-Runner, je einer pro Repo, alle
aktiv (`systemctl list-units 'actions.runner.*'`). Ein Deploy wartet also
nie auf ein anderes Repo.

Wartezeit zwischen „Workflow erstellt" und „Lauf gestartet", letzte 30
Läufe je Repo:

| Repo | Schnitt | längste |
|---|---|---|
| Mitdenka | 64 s | **1922 s** |
| AppBaua | 15 s | 456 s |
| Ischenka | 0 s | 0 s |
| Wegfara | 0 s | 0 s |
| Wellarita | 0 s | 0 s |

Der Eindruck hat also einen realen Kern — aber nur bei Mitdenka, und die
Ursache ist nicht die Zahl der Runner:

```
07:16:32 erstellt, 07:16:32 gestartet, 07:48:27 fertig
07:48:50 erstellt, 08:20:52 gestartet  ← 32 min gewartet
```

Der zweite Lauf wartete, weil **derselbe Repo-Runner noch mit dem ersten
beschäftigt war** — zwei Pushes kurz hintereinander, und die Suite
dauert 22 Minuten. Ein zweiter Runner für Mitdenka würde die Wartezeit
beseitigen, aber dafür **zwei 22-Minuten-Suiten gleichzeitig** auf einer
Maschine starten, die schon bei Last 18–21 von 12 Kernen läuft.

Die Wartezeit ist also ein *Symptom* der langsamen Suite, nicht ein
eigenes Problem.

## Der Rechner ist am Anschlag

```
RAM:   11 GB total, 3 GB verfügbar
Last:  18–21 bei 12 Kernen
appbaua-prod-worker:  2,3 GB / 6 GB,  307 % CPU
wellarita-dev-app:    1,06 GB / 4 GB, 208 % CPU
```

Das begrenzt alles, was auf Parallelität setzt: mehr Runner, höheres
`maxWorkers`, mehr gleichzeitige Worker-Läufe.

# Das Muster

Nicht der Worker ist langsam, sondern **eine einzige Testsuite ist 20×
teurer als die der anderen Repos — und der Worker ließ sie viermal je
Paket laufen.** Jede beobachtete Verzögerung, auch die Runner-Wartezeit,
ist eine Folge davon.

# Was dagegen spricht

**Die Messung steht auf einem einzigen Lauf.** req-067 ist seit 13:32
auf prod, bis 16:15 lief genau ein Mitdenka-Paket darunter (27 min).
Ein zweiter Lauf könnte anders ausfallen — etwa wenn eine rote
Vollprüfung eine Reparatur erzwingt und die Suite erneut läuft.

**Die 23,7 s je Datei sind ein Durchschnitt.** Ob alle 56 Dateien
gleich teuer sind oder einige Ausreißer den Schnitt treiben, habe ich
nicht geprüft. Trifft Letzteres zu, wäre der Hebel kleiner als die
Tabelle suggeriert.

**„Früher 10 Minuten" könnte doch stimmen** — für Mitdenka-Pakete mit
nur einem Kriterium. Die Suite lief dann zweimal statt achtmal. Ich habe
die Laufzeiten nicht nach Kriterienzahl aufgeschlüsselt; der Eindruck
könnte sich auf kleine Pakete von damals beziehen und wäre dann richtig.

**Der Vergleich mit Wegfara ist nicht ganz fair.** Wegfaras Tests nutzen
kein PGlite je Datei. Es zeigt, dass es schneller geht — nicht, dass
Mitdenka ohne Weiteres dorthin kommt.

# Kandidaten

## 1. Eine PGlite-Instanz je Worker statt je Testdatei

- **Ändert:** Die 56 Postgres-Starts fallen auf zwei (einen je Worker).
  Jede Testdatei bekommt stattdessen ein eigenes Schema oder eine
  Transaktion, die am Ende zurückgerollt wird — Isolation bleibt.
- **Adressiert:** den Flaschenhals direkt, 22 der 27 Minuten.
- **Löst nicht:** nichts an appbaua. Gehört ins Repo **Mitdenka**.
- **Nebenwirkung:** Tests, die auf eine frische Datenbank bauen, müssen
  angepasst werden. Das ist Arbeit an 56 Dateien, kein Einzeiler.

## 2. `maxWorkers` erhöhen — erst nach Kandidat 1

- **Ändert:** mehr Dateien gleichzeitig, bei 12 Kernen theoretisch 6×.
- **Adressiert:** denselben Flaschenhals, ohne die Tests anzufassen.
- **Löst nicht:** das Speicherproblem. **Heute nicht machbar:** 3 GB
  frei, Last 18–21; bug-002 war genau dieser Fehler. Nach Kandidat 1
  kostet eine Instanz je Worker so wenig, dass es gefahrlos geht.

## 3. Die Suite nach Bereichen schneiden

- **Ändert:** Der Worker lässt im Gate nur die Suite des berührten
  Bereichs laufen, die volle nur vor dem Deploy nach prod.
- **Adressiert:** die verbleibenden 22 Minuten je Paket.
- **Löst nicht:** die Kosten der Suite selbst. Und es lockert das
  Qualitätsnetz — ein Paket könnte etwas außerhalb seines Bereichs
  brechen und es erst beim prod-Deploy auffallen.

## 4. Ein zweiter Runner für Mitdenka

- **Ändert:** Zwei Pushes kurz hintereinander blockieren sich nicht mehr
  (einmal 32 Minuten gemessen).
- **Adressiert:** nur das Symptom, und das seltener als gedacht — 9 von
  10 Läufen warteten 0 Sekunden.
- **Löst nicht:** die Suite-Dauer. **Und es verschlechtert sie
  vermutlich:** zwei 22-Minuten-Suiten gleichzeitig auf einer Maschine
  bei Last 20. Erst sinnvoll, wenn Kandidat 1 die Suite billig gemacht
  hat.

# Nicht betrachtet

- **Den Beelink aufrüsten.** Mehr RAM würde Kandidat 2 und 4 öffnen,
  ist aber eine Beschaffungsentscheidung und kein Software-Befund.
- **Ob die anderen Repos ähnliche Fallen haben.** Geprüft wurden
  Mitdenka, AppBaua, Wegfara; Knipsa, Uftischa, LivingGarden* und
  CellarVoice nicht.
- **Die Laufzeit der Business-Requirements-Läufe** (Ischenka, 15–20 min
  je Lauf). Die enthalten keine Testsuite und sind von diesem Befund
  nicht betroffen.
