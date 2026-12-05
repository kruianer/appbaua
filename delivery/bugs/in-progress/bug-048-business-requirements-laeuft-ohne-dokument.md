---
id: bug-048
app: appbaua
req: req-060
priority: normal
created: 2026-12-05
---

# Observed

Der Task "Business Requirements" startet in Repos, die gar kein
Business-Requirements-Dokument haben — und sogar in solchen, die den
Ordner nicht besitzen.

Am 05.12. um 16:30 liefen gleichzeitig:

```
Uftischa   / Business Requirements
Knipsa     / Business Requirements
Wellarita  / Business Requirements
```

Keines dieser drei Repos hat den Ordner `delivery/business-requirements/`.
Von neun Repos hat ihn nur Ischenka — die anderen acht nicht.

Jeder dieser Läufe endet folgenlos, wie req-060 es vorsieht ("entsteht
KEIN Entwurf und KEIN Fehler"). Er kostet aber einen vollen
Claude-Lauf, um festzustellen, dass nichts zu tun ist.

Seit das Tempo einstellbar ist (req-065) fällt das ins Gewicht: Bei
8 Läufen pro Tag und 8 Repos ohne Dokument sind das bis zu 64
Leerläufe täglich — und sie belegen die Plätze der gleichzeitigen
Läufe, die echte Arbeit bräuchte.

# Expected

Hat ein Repo kein Business-Requirements-Dokument, wird für diesen Task
kein Lauf begonnen. Dass keines da ist, lässt sich am Repo ablesen —
so wie bei Bugs und Requirements an ihrem `ready/`-Ordner.

Ein Repo mit Dokument verhält sich unverändert.

# Steps

1. Ein aktives Repo ohne `delivery/business-requirements/` ansehen
   (etwa Knipsa)
2. Warten, bis der Worker es an die Reihe nimmt
3. Im Verlauf steht ein Lauf "Business Requirements", der nichts
   bewirkt hat

# Fix

Bevor ein Lauf "Business Requirements" beginnt, sieht die Worker-Schleife
in der Arbeitskopie des Repos nach, ob unter `delivery/business-requirements/`
ein Dokument liegt (die README zählt nicht). Ohne Dokument beginnt kein
Lauf: kein belegter Platz, keine Anzeige als laufend, kein Holen des Repos,
keine Zeile im Verlauf. Die Arbeitskopie haben die Schritte davor in
derselben Runde gerade aufgefrischt. Gibt es noch keine Arbeitskopie,
beginnt der Lauf wie bisher und überspringt still, falls nichts da ist.
Ein Repo mit Dokument verhält sich unverändert.
