---
id: req-058
title: Aus einer freigegebenen Idee wird ein Requirement
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-02
---

# Goal (Why)

Entscheide ich mich für eine Idee, liegt zwischen ihr und einem
umsetzbaren Requirement noch Arbeit: Eine Idee beschreibt einen
Gedanken, kein Verhalten — sie hat keine Abnahmekriterien und keine
Abgrenzung. Heute müsste ich diesen Schritt selbst machen, und genau
daran bleibt es hängen.

# Function (What)

Ich kann eine Idee im Repo als freigegeben kennzeichnen.

Der Worker macht daraus ein Requirement: Er liest die Idee, prüft sie
gegen die Vision des Repos und das bereits Gebaute, und schreibt ein
Requirement mit Abnahmekriterien und Abgrenzung.

Das Requirement landet dort, wo ein von mir geschriebenes auch landet,
bevor ich es freigebe — ich sehe es an, bevor daran gearbeitet wird.

Die Idee wandert zu den umgesetzten. Im Requirement steht, aus welcher
Idee es stammt.

Passt eine Idee nicht mehr zur Vision oder ist sie längst erledigt,
schreibt der Worker kein Requirement, sondern vermerkt das.

# Acceptance Criteria

- [x] Given ich habe eine Idee als freigegeben gekennzeichnet, when
      der Worker das Repo an die Reihe nimmt, then entsteht daraus ein
      Requirement.
- [x] Given der Worker hat ein Requirement aus einer Idee geschrieben,
      when ich es lese, then hat es Abnahmekriterien.
- [x] Given der Worker hat ein Requirement aus einer Idee geschrieben,
      when ich es lese, then steht darin, aus welcher Idee es stammt.
- [x] Given der Worker hat ein Requirement aus einer Idee geschrieben,
      when ich ins Repo sehe, then liegt es dort, wo es auf meine
      Freigabe wartet.
- [ ] Given der Worker hat ein Requirement aus einer Idee geschrieben,
      when ich die offenen Ideen ansehe, then ist diese Idee NICHT
      mehr dabei.
- [ ] Given eine freigegebene Idee widerspricht der Vision des Repos,
      when der Worker sie bearbeitet, then entsteht KEIN Requirement
      und der Verlauf sagt warum.
- [ ] Given eine freigegebene Idee beschreibt etwas, das bereits
      gebaut ist, when der Worker sie bearbeitet, then entsteht KEIN
      Requirement und der Verlauf sagt warum.
- [x] Given ich habe keine Idee freigegeben, when der Worker das Repo
      an die Reihe nimmt, then wird KEIN Requirement aus einer Idee
      geschrieben.

# Constraints

- Das Requirement geht nicht direkt in Arbeit. Zwischen Idee und
  Umsetzung steht meine Freigabe — wie bei jedem Requirement, das ich
  selbst schreibe.
- Die Vision des Repos ist bindend. Eine Idee, die ihr widerspricht,
  wird nicht umgesetzt, auch wenn ich sie freigegeben habe.

# Out of Scope

- Die Umsetzung des entstandenen Requirements. Es wartet auf meine
  Freigabe wie jedes andere.
- Mehrere Ideen zu einem Requirement zusammenfassen.
- Eine Ansicht in appbaua, um Ideen freizugeben. Das geschieht im
  Repo.
- Das Erinnern an alte Ideen — das ist req-057.
- Eine Rückfrage an mich, wenn die Idee unklar ist. Der Worker
  entscheidet oder lässt es.

# Herkunft

Analyse `delivery/analyze-feedback/af-002-wo-die-arbeit-versickert.md`,
Befund 1, Kandidat 1 (zweiter Teil).
