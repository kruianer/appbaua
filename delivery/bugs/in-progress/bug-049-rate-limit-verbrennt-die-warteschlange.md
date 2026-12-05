---
id: bug-049
app: appbaua
req: req-029
priority: high
created: 2026-12-06
---

# Beobachtet

In der Nacht vom 5. auf den 6.12. hat der Worker die komplette
Warteschlange von Mitdenka verbrannt: 17 Pakete — req-051 bis req-060
und bug-014 bis bug-020 — wanderten zwischen 21:20 und 22:44 im
Minutentakt aus `ready/` nach `failed/`, ohne dass an einem einzigen
eine Zeile gearbeitet wurde.

Jeder dieser Läufe endete mit derselben Meldung:

```
Claude-Lauf fehlgeschlagen: You've hit your 5-hour limit · resets 10:50pm (UTC)
→ nach failed/ verschoben (auf dev gepusht)
```

Je Paket entstand ein Commit, der nur die .md verschiebt — kein Code.

Die Ursache liegt in [lib/rate-limit.ts](lib/rate-limit.ts): Keines der
acht Muster in `RATE_LIMIT_PATTERNS` trifft den Satz, den die CLI heute
schreibt. Nachgeprüft gegen den echten Fehlertext:

| Text | erkannt |
|---|---|
| `You've hit your 5-hour limit · resets 10:50pm (UTC)` | **nein** |
| `You've hit your weekly limit · resets Monday` | **nein** |
| `Claude usage limit reached` | ja |

`isRateLimit()` gibt `false` zurück — und damit greift der Zweig in
[lib/execute-step.ts:795](lib/execute-step.ts#L795) nicht, der genau
diesen Fall abfangen soll. Das Paket fällt stattdessen in die normale
Fehlschlag-Behandlung.

Bemerkenswert: `resetAtFrom()` versteht denselben Text sehr wohl und
liefert die Reset-Zeit korrekt (`10:50pm (UTC)` → 1796597400000, siehe
bug-011). Es scheitert also nur das Erkennen, nicht das Auswerten.

# Erwartet

Ein Rate-Limit ist kein Fehlschlag des Arbeitspakets — so steht es in
req-029 und so ist `execute-step.ts` auch gebaut. Erwartet wird:

- Die .md bleibt in `ready/`.
- Der Durchgang pausiert bis zur Reset-Zeit, statt die Schlange
  weiter durchzureißen.
- Kein Commit, der ein unbearbeitetes Paket als fehlgeschlagen ablegt.

Dass die Muster heute veralten können, ohne dass es auffällt, ist der
eigentliche Schaden: Der Schutzmechanismus ist vorhanden und wirkungslos.
Die Muster sollten die aktuelle Formulierung abdecken ("hit your … limit"
in beiden Varianten) und so gefasst sein, dass eine künftige
Umformulierung nicht gleich wieder die ganze Schlange kostet.

# Schritte

1. Warteschlange mit mehreren Paketen füllen.
2. Das 5-Stunden-Limit erreichen.
3. Zusehen, wie jedes Paket einzeln nach `failed/` wandert.

# Hinweis

Die 17 Pakete wurden am 6.12. von Hand nach `ready/` zurückgelegt
(Commit 182091d in Mitdenka) — sie sind nicht verloren. Der Fehler
selbst ist damit nicht behoben.

# Fix

`isRateLimit()` erkennt ein Limit jetzt auf zwei voneinander unabhängigen
Wegen:

1. Am Rahmen des Satzes — "hit … limit" innerhalb eines Satzes —, egal
   wie das Fenster dazwischen heißt ("5-hour", "weekly", "daily", …).
2. An der Reset-Zeit, mit der jede Limit-Meldung endet ("resets 10:50pm
   (UTC)", "resets Monday", "resets at 2026-…", Unix-Zeitstempel). Ein
   echter Fehlschlag eines Pakets nennt nie eine Reset-Zeit. Formuliert
   die CLI den ersten Teil des Satzes künftig wieder um, greift dieser
   zweite Weg weiter.

Damit läuft der vorhandene Zweig aus req-029 wieder an: Die .md bleibt in
`ready/`, es entsteht kein Commit, und der Durchgang pausiert bis zur
genannten Reset-Zeit. Ein Test in `execute-step` spielt das mit dem
wortgleichen Text aus der Nacht vom 05.12. durch.
