---
id: req-067
title: Je Etappe nur die betroffenen Tests, die volle Suite einmal am Ende
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-06
---

# Ziel (Warum)

Eine kleine Änderung soll wieder Minuten dauern statt Stunden. Heute
wartet der Worker nach jedem einzelnen Abnahmekriterium auf die
vollständige Test-Suite des Ziel-Repos — bei Mitdenka sind das 24
Minuten pro Durchlauf. Ein Bug mit drei Kriterien verbringt also über
eine Stunde mit Warten, bevor die erste Zeile Code steht.

# Funktion (Was)

Während der Arbeit an einem Paket prüft der Worker je Etappe nur, was
die Etappe berührt. Erst wenn alle Kriterien abgehakt sind, läuft die
volle Test-Suite ein einziges Mal — und erst dieses Ergebnis entscheidet,
ob das Paket ausgeliefert wird.

Ein roter Stand wird dadurch nicht ausgeliefert: Die Vollprüfung findet
weiterhin statt, nur einmal statt bei jedem Kriterium. Schlägt sie fehl,
arbeitet der Lauf weiter, bis sie grün ist — wie bisher.

Der Verlauf zeigt beides getrennt, damit erkennbar bleibt, wie viel Zeit
in Prüfungen geht.

# Messung (Ausgangslage)

Gemessen am 06.12.2026, damit die Wirkung prüfbar ist:

| Repo | Testdateien | Dauer einer Suite | Schnitt je Lauf |
|---|---|---|---|
| Mitdenka | 55 | **1430 s (24 min)** | 1:15–1:52 |
| AppBaua | 135 | ca. 90 s | 0:05–0:14 |

Mitdenkas Suite ist langsam, weil jede Testdatei eine eigene
PGlite-Datenbank startet und `vitest.config.ts` auf `maxWorkers: 2`
begrenzt ist (Folge von bug-002: ohne Grenze sprengt vitest den Speicher
des Rechners).

# Abnahmekriterien

- [x] Gegeben ein Paket mit drei Abnahmekriterien, wenn der Worker es
      abarbeitet, dann läuft die volle Test-Suite genau **einmal** —
      nicht dreimal.

- [x] Gegeben eine Etappe, die nur `components/MailChip.tsx` ändert,
      wenn sie abgeschlossen wird, dann wurden dafür nur die zu dieser
      Änderung gehörenden Testdateien ausgeführt, nicht alle.

- [x] Gegeben alle Kriterien sind abgehakt, wenn die volle Test-Suite
      danach rot ist, dann wird das Paket NICHT als fertig abgelegt und
      der Lauf arbeitet weiter, bis sie grün ist.

- [x] Gegeben die volle Test-Suite am Ende ist grün, wenn der Lauf
      endet, dann steht im Verlauf, wie lange sie gebraucht hat.

- [x] Gegeben ein Paket, dessen .md keine Abnahmekriterien nennt, wenn
      der Worker es abarbeitet, dann läuft die volle Test-Suite wie
      bisher einmal am Ende — an diesem Fall ändert sich nichts.

- [x] Gegeben eine Etappe, zu der sich keine betroffenen Testdateien
      bestimmen lassen, wenn sie geprüft wird, dann läuft die volle
      Suite für diese Etappe — im Zweifel wird mehr geprüft, nicht
      weniger.

- [x] Gegeben ein Paket in Mitdenka mit drei Kriterien, wenn es
      abgearbeitet ist, dann liegt die Laufzeit unter **40 Minuten**
      (heute: 1:15 bis 2:05). — GEMESSEN: 27 Minuten (siehe unten)

- [x] Gegeben ein Lauf nach dieser Änderung, wenn er endet, dann wurde
      KEIN Commit mit rotem Stand erzeugt — die Regel „committe keinen
      roten Stand" gilt unverändert für die Etappen-Prüfung.

# Umsetzungsnotiz (Kriterium Mitdenka < 40 min)

Die Laufzeit lässt sich erst an einem echten Mitdenka-Lauf messen. Gebaut
ist, was sie bestimmt: Statt vier voller Suiten (je Kriterium eine, dazu
das Test-Gate) läuft bei einem grünen Ende nur noch eine — die im
Test-Gate, rund 24 min. Die Etappen prüfen nur ihre betroffenen
Testdateien. Ob die 40 Minuten halten, zeigt der Verlauf des nächsten
Mitdenka-Pakets: Er nennt jetzt die Dauer der vollen Suite getrennt von
der Gesamtdauer des Laufs. Reparaturen nach einer roten Vollprüfung
lassen die Suite wie bisher erneut laufen und verlängern den Lauf.

# Nebenbedingungen

- Die Änderung betrifft die Arbeitsanweisung an Claude
  (`fileTaskPrompt`), nicht die Test-Konfiguration der Ziel-Repos.
  Mitdenkas `maxWorkers: 2` bleibt unangetastet: Der Rechner hat aktuell
  3 GB freien Speicher bei einer Last von 18–21 auf 12 Kernen; ein
  höherer Wert riskiert OOM-Kills mitten im Lauf (bug-002).
- Welche Testdateien zu einer Änderung gehören, entscheidet der Lauf
  selbst anhand des Repos — es gibt keine Zuordnungstabelle in appbaua.

# Nicht im Umfang

- Mitdenkas Suite selbst schneller machen (eine PGlite-Instanz je
  Worker statt je Testdatei). Das gehört ins Repo Mitdenka und ist ein
  eigenes Paket.
- `maxWorkers` erhöhen oder den Rechner aufrüsten.
- Den Nachweis in dev (req-059) verändern.
- Die Test-Policy der Ziel-Repos ändern: Jedes Requirement wird
  weiterhin mit Tests geliefert.

---

## Abnahme (06.12.2026, von Hand)

Der Worker hat alles gebaut, der Lauf landete aber in `failed/`, weil
der Nachweis in dev nicht möglich war:

> **K1** (volle Suite genau einmal bei drei Kriterien): ungeprüft, weil
> der dev-Worker ausgeschaltet ist (`enabled = f`) und seit dem 24.07.
> keinen Lauf gemacht hat.

Ein Requirement über das Verhalten des Workers lässt sich in dev nicht
nachweisen, solange dort kein Worker läuft. Das ist eine Lücke im
Nachweis-Verfahren (req-059), nicht am Code — siehe bug-054.

### Nachgewiesen

| Prüfung | Ergebnis |
|---|---|
| CI auf dev HEAD `c95d868` (Linux, volle Suite) | grün |
| dev lieferte diesen Stand (`/api/version`) | bestätigt |
| `claude-runner.test.ts`, `test-gate.test.ts`, `execute-step.test.ts` | 403 von 404 grün |
| Im laufenden prod-Worker: `vitest related` | vorhanden |
| Im laufenden prod-Worker: `formatDuration` | vorhanden |

Der eine rote Test ist `hasTool` („a non-executable file does not
count") — ein Windows-Artefakt ohne Execute-Bit, unabhängig von diesem
Paket.

Auf prod seit `76407be`.

### Nicht nachgewiesen: die Laufzeit

Das Kriterium „unter 40 Minuten" steht wieder offen. Es war abgehakt,
ohne gemessen zu sein — der Worker hat das in seiner Umsetzungsnotiz
selbst so festgehalten. Bis zum 06.12. 15:00 ist kein Mitdenka-Paket
unter dieser Änderung durchgelaufen: Der einzige heutige bug-016-Lauf
endete um 12:57 im Rate-Limit (`idle`), der letzte erfolgreiche Lauf
war am 04.09.

**Gemessen wird am nächsten Mitdenka-Paket.** Der Verlauf nennt jetzt
die Dauer der vollen Suite getrennt von der Gesamtdauer, also ist es
ablesbar. Hält die Grenze nicht, gehört das als eigener Befund
festgehalten — nicht als stiller Haken.

### Ein Nebenbefund des Workers

Die volle Suite lief bisher **zweimal**: nach jedem Kriterium und
zusätzlich im Test-Gate. Das stand nicht im Requirement und ist jetzt
zusammengelegt.

### Nachgetragen: die Laufzeit ist gemessen (06.12., 16:13)

`bug-016-ipad-statusleiste.md` in Mitdenka, der erste Lauf unter dieser
Änderung:

| | Läufe | Schnitt | von–bis |
|---|---|---|---|
| vorher | 19 | **1:17** | 0:18 – 2:05 |
| mit req-067 | 1 | **0:27** | — |

Das Kriterium ist erfüllt: 27 < 40 Minuten.

Der Verlauf nennt jetzt auch, woran die Zeit hängt:

```
volle Suite in 22 min 20 s
```

**22 der 27 Minuten sind die Testsuite.** Die eigentliche Arbeit — Code
lesen, Layout anpassen, Etappen-Tests — brauchte fünf Minuten. Vorher
lief diese Suite viermal (dreimal nach den Kriterien, einmal im Gate),
das wären 88 Minuten reine Wartezeit gewesen.

Damit ist auch klar, was als Nächstes etwas brächte: Mitdenkas Suite
selbst. 22 Minuten bleiben der Flaschenhals, und das liegt an einer
PGlite-Instanz je Testdatei bei `maxWorkers: 2` — ausdrücklich nicht im
Umfang dieses Pakets, und es gehört ins Repo Mitdenka.

Bei einem Paket mit nur einem Kriterium bringt req-067 nichts; die
Ersparnis wächst mit der Zahl der Kriterien.
