---
id: bug-047
app: appbaua
priority: high
created: 2026-12-05
---

# Observed

Bricht ein Lauf ab, während Claude eine Datei geschrieben hat, bleibt
diese Änderung in der Arbeitskopie liegen — und danach scheitert
**jeder** Lauf dieses Repos beim Vorbereiten:

```
Repo vorbereiten fehlgeschlagen (Mitdenka): Error: checkout dev failed:
error: Your local changes to the following files would be overwritten
by checkout: tests/plugins-tidy.test.ts
```

Am 05.12. um 16:30 beobachtet: Der Deploy nach prod startete die
Container neu und brach damit den laufenden req-050-Lauf in Mitdenka
ab. Zurück blieb eine halbfertige Testdatei (214 hinzugefügte Zeilen).
Danach scheiterten drei Mitdenka-Läufe innerhalb einer Minute —
Business Requirements, Freigegebene Ideen und Feedback —, alle mit
derselben Meldung.

Von Hand behoben mit `git checkout -- <datei>` in der Arbeitskopie;
danach lief das Repo wieder.

Das Repo ist damit vollständig blockiert, nicht nur für die Aufgabe,
die abgebrochen wurde. Und es fällt schlecht auf: Die Läufe scheitern
in Sekunden, also sieht der Verlauf nach Betrieb aus, nicht nach
Stillstand.

Vermutlich dieselbe Ursache wie bug-044 (Knipsa, Uftischa und
LivingGardenKeeper standen seit dem 16.11. still, nachdem dort ein Lauf
an einem DNS-Ausfall gescheitert war).

# Expected

Vor dem Vorbereiten eines Repos räumt der Worker auf, was ein früherer
Lauf liegengelassen hat. Eine abgebrochene Arbeit blockiert höchstens
ihren eigenen Lauf, nie die folgenden — und nie andere Aufgaben
desselben Repos.

Was dabei verworfen wird, nennt der Verlauf.

# Steps

1. Einen langen Lauf in einem Repo starten (etwa ein Requirement, an
   dem Claude Dateien schreibt)
2. Mitten darin den Worker-Container neu starten
3. Zusehen, wie der nächste Lauf dieses Repos am `checkout` scheitert
4. Dasselbe gilt für jede weitere Aufgabe dieses Repos
