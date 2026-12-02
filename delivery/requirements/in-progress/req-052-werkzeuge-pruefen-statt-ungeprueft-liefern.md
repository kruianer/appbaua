---
id: req-052
title: Fehlendes Werkzeug hält das Repo an, statt es durchzuwinken
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-02
changes: req-025
---

# Goal (Why)

In den letzten 90 Tagen hat der Worker 298 Pakete ausgeliefert, ohne
sie je geprüft zu haben — sie sahen im Verlauf erfolgreich aus. Der
Grund war jedes Mal derselbe: ein Werkzeug fehlte, also lief der Test
gar nicht erst, und das galt als „nicht schlimm". Ich will, dass
nichts ausgeliefert wird, was nicht geprüft wurde.

# Function (What)

Bevor der Worker an einem Repo arbeitet, stellt er fest, ob er die
Werkzeuge hat, die dieses Repo für seine Befehle braucht. Er leitet
sie aus den Befehlen ab, die im Repo hinterlegt sind.

Fehlt ein Werkzeug, überspringt er **dieses eine Repo** und arbeitet
die übrigen weiter ab. Im Verlauf steht, welches Werkzeug fehlt und
für welches Repo.

Kann er prüfen, gilt: Was die Prüfung nicht besteht, wird nicht
ausgeliefert. Dass eine Prüfung nicht durchführbar war, ist kein Grund
mehr, trotzdem auszuliefern.

Hat ein Repo gar keine Prüfung hinterlegt, bleibt es wie bisher — das
ist etwas anderes als eine Prüfung, die nicht laufen kann.

# Acceptance Criteria

- [x] Given das Repo "Mitdenka" verlangt ein Werkzeug, das dem Worker
      fehlt, when er dieses Repo an die Reihe nimmt, then liefert er
      dort NICHTS aus.
- [x] Given der Worker hat "Mitdenka" wegen eines fehlenden Werkzeugs
      übersprungen, when ich den Verlauf ansehe, then steht dort der
      Name des fehlenden Werkzeugs.
- [x] Given der Worker hat "Mitdenka" übersprungen, when danach
      "CellarVoice" an der Reihe ist, then arbeitet er dieses Repo
      normal ab.
- [x] Given dem Worker fehlt ein Werkzeug für "Mitdenka", when ich den
      Verlauf ansehe, then ist dieser Lauf NICHT als erfolgreich
      ausgewiesen.
- [x] Given ein Repo hat überhaupt keine Prüfung hinterlegt, when der
      Worker dort ein Paket abschließt, then liefert er es aus und
      vermerkt, dass es nichts zu prüfen gab.
- [x] Given die Prüfung eines Repos ist durchführbar und besteht, when
      das Paket fertig ist, then wird es ausgeliefert.
- [ ] Given ein Werkzeug wurde nachgerüstet, when der Worker das Repo
      erneut an die Reihe nimmt, then arbeitet er es ab, ohne dass ich
      etwas zurücksetzen muss.

# Constraints

- Die benötigten Werkzeuge werden aus den Befehlen abgeleitet, die das
  Repo bereits hinterlegt hat. Kein Repo muss dafür etwas Neues
  pflegen.
- Dies ändert req-025: Dort wurde entschieden, dass „wir konnten nicht
  prüfen" nicht wie „es ist kaputt" behandelt wird und der Lauf
  durchgelassen wird. Diese Entscheidung wird zurückgenommen — die
  Unterscheidung bleibt im Verlauf sichtbar, aber sie lässt nichts
  mehr durch.

# Out of Scope

- Das Nachrüsten des fehlenden Werkzeugs. Der Worker macht die Lücke
  sichtbar; sie zu schließen bleibt ein bewusster Schritt.
- Mehrfache Reparaturversuche bei einer fehlgeschlagenen Prüfung —
  das ist req-053.
- Die Prüfung des Worker-Abbilds beim Ausrollen — das ist req-054.
- Eine Benachrichtigung außerhalb der App, wenn ein Repo übersprungen
  wird.

# Herkunft

Analyse `delivery/analyze-feedback/af-001-worker-autonomie.md`,
Befund 4 und 7, Kandidat 1 und 3.
