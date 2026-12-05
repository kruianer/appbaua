---
id: bug-046
app: appbaua
req: req-061
priority: high
created: 2026-12-05
---

# Observed

Gebe ich in einem Repo Arbeit frei, während der Worker gerade läuft,
bleibt sie liegen — auch wenn von den gleichzeitigen Läufen ein Platz
frei ist.

Gemessen am 05.12.:

| Zeit | Ereignis |
|---|---|
| 13:09 | Lauf beginnt: AppBaua / Bugs |
| 13:10 | Lauf beginnt: Ischenka / Business Requirements |
| 13:11 | req-050 nach Mitdenka `ready/` gepusht |
| 13:18 | req-051 und req-052 dazu |
| 13:20 | AppBaua fertig |
| 13:21 | Ischenka fertig |

`max_parallel` stand auf 3. Von 13:11 bis 13:21 war also ein Platz
frei und Arbeit vorhanden — gestartet wurde nichts. Erst nach dem Ende
des Durchgangs erschien Mitdenka in der Vorschau.

Der Grund: Der Worker plant einmal je Durchgang, welche Repos Arbeit
haben (`groupByRepo(steps)` in `lib/worker-loop.ts`). Einstellungen —
Hauptschalter, Obergrenze, Budgets — liest er vor jedem neuen Lauf neu;
die Liste der Repos mit Arbeit aber nicht. Ein Repo, das erst während
des Durchgangs etwas bekommt, ist in dieser Liste nicht enthalten.

Wie lange das dauert, hängt am längsten laufenden Schritt: Bei
Claude-Läufen von 10 bis 50 Minuten kann eine Stunde vergehen. Ist
dagegen gar nichts zu tun, wartet der Worker nur fünf Minuten und plant
neu — deshalb reagiert er bei leerem Durchgang viel schneller als bei
einem belegten.

Das nimmt req-061 die Wirkung: Die gleichzeitigen Läufe sind da, der
Platz ist frei, und trotzdem passiert nichts.

# Expected

Ist ein Platz frei und hat ein Repo Arbeit, nimmt der Worker sie sich —
ohne auf das Ende des laufenden Durchgangs zu warten.

Dabei bleibt es bei höchstens einem Lauf je Repo, bei der Reihenfolge
der Repos für die Platzvergabe und bei den geltenden Budgets.

# Steps

1. `max_parallel` auf 3 stellen
2. Warten, bis zwei lange Läufe gleichzeitig laufen
3. In einem dritten, aktiven Repo ein Requirement nach `ready/` pushen
4. Zusehen: Der freie Platz bleibt leer, bis beide Läufe fertig sind
