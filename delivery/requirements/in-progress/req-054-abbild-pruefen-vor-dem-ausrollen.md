---
id: req-054
title: Das Worker-Abbild wird geprüft, bevor es ausgerollt wird
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-02
---

# Goal (Why)

Siebenmal in neun Monaten lief dasselbe ab: Der Worker bekam eine neue
Fassung, im Betrieb fehlte ihm ein Werkzeug, und es fiel erst auf, als
er nicht mehr arbeiten konnte. Die Prüfung vor dem Ausrollen sieht das
nie — sie prüft den Quelltext, nicht die Umgebung, in der er läuft.

# Function (What)

Bevor eine neue Fassung des Workers ausgerollt wird, wird seine
Umgebung geprüft: Hat sie die Werkzeuge, die die betreuten Repos für
ihre Befehle brauchen?

Fehlt etwas, wird nicht ausgerollt. Die bisherige Fassung läuft weiter,
und in der Prüfung steht, welches Werkzeug fehlt.

Das gilt für den Worker. Die App selbst wird davon nicht berührt.

# Acceptance Criteria

- [ ] Given eine neue Fassung des Workers, der ein benötigtes Werkzeug
      fehlt, when sie ausgerollt werden soll, then scheitert das
      Ausrollen.
- [x] Given das Ausrollen ist daran gescheitert, when ich das Ergebnis
      ansehe, then steht dort der Name des fehlenden Werkzeugs.
- [ ] Given das Ausrollen ist daran gescheitert, when ich die
      laufenden Dienste ansehe, then läuft die bisherige Fassung des
      Workers weiter.
- [ ] Given eine neue Fassung hat alle benötigten Werkzeuge, when sie
      ausgerollt wird, then läuft sie danach.
- [ ] Given eine Änderung betrifft nur die App und nicht den Worker,
      when sie ausgerollt wird, then wird sie durch diese Prüfung
      NICHT aufgehalten.
- [x] Given die Prüfung läuft, when ich ihr Ergebnis ansehe, then
      erkenne ich, welche Werkzeuge geprüft wurden.

# Constraints

- Geprüft wird die Umgebung des Workers, wie sie im Betrieb tatsächlich
  entsteht — nicht der Quelltext und nicht die Umgebung des Rechners,
  auf dem gebaut wird.
- Welche Werkzeuge nötig sind, ergibt sich aus denselben Befehlen der
  Repos wie in req-052. Es gibt nur eine Quelle dafür.

# Out of Scope

- Das Nachrüsten eines fehlenden Werkzeugs. Die Prüfung meldet, sie
  repariert nicht.
- Repos, die nach dem Ausrollen hinzukommen oder ihre Befehle ändern.
  Dafür gibt es die Prüfung vor dem Lauf (req-052).
- Dieselbe Prüfung für die App oder für andere Dienste.
- Eine Benachrichtigung außerhalb der App, wenn das Ausrollen
  scheitert.

# Herkunft

Analyse `delivery/analyze-feedback/af-001-worker-autonomie.md`,
Befund 8 und 9, Kandidat 3.
