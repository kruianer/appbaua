---
id: req-060
title: Aus einem Business-Requirements-Dokument entstehen Requirement-Entwürfe
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-04
---

# Goal (Why)

Für eine App habe ich 208 Business Requirements in einem Dokument
beschrieben — was sie tun soll, nicht wie. Daraus einzeln Requirements
zu schreiben, wären Wochen Handarbeit, und solange sie nicht
geschrieben sind, kann der Worker nichts davon bauen. Diesen Schritt
soll er selbst machen, Stück für Stück, über Tage hinweg.

# Function (What)

Der Ordner, in den ein Business-Requirements-Dokument gehört, gehört
zur Delivery-Struktur eines Repos — ich lege mein Dokument dort ab.
Der Worker hat dafür einen eigenen Task-Typ.

Pro Lauf nimmt er die nächsten noch unbearbeiteten Business
Requirements und schreibt für jedes einen Requirement-Entwurf — mit
Zielsetzung, Funktionsbeschreibung, Abnahmekriterien und Abgrenzung,
wie bei einem von mir geschriebenen. Er fragt nicht; wo das Dokument
offen lässt, trifft er die beste Annahme und schreibt sie sichtbar in
den Entwurf.

Die Entwürfe warten auf meine Freigabe. Ich sehe sie durch, bevor
daran gearbeitet wird.

Der nächste Lauf macht dort weiter, wo der letzte aufgehört hat — auch
wenn der vorherige an einem Zeitlimit, einem Rate-Limit oder einer
abgelaufenen Anmeldung endete. Woran er das erkennt, ergibt sich aus
den bereits erzeugten Entwürfen, nicht aus einem mitgeführten Zähler.

Sind alle Business Requirements des Dokuments bearbeitet, tut der Task
nichts mehr.

# Acceptance Criteria

- [x] Given ein Business-Requirements-Dokument mit 208 Business
      Requirements liegt im Repo und keines ist bearbeitet, when der
      Worker den Task ausführt, then entstehen 10 Requirement-Entwürfe.
- [x] Given ein Requirement-Entwurf ist entstanden, when ich ihn lese,
      then hat er Abnahmekriterien.
- [x] Given ein Requirement-Entwurf ist entstanden, when ich ihn lese,
      then steht darin, aus welchem Business Requirement er stammt.
- [x] Given ein Requirement-Entwurf ist entstanden, when ich ins Repo
      sehe, then liegt er dort, wo er auf meine Freigabe wartet.
- [x] Given der Worker hat beim Schreiben eines Entwurfs eine Annahme
      getroffen, weil das Business Requirement die Frage offen lässt,
      when ich den Entwurf lese, then ist diese Annahme als solche
      erkennbar.
- [x] Given 10 Business Requirements sind bearbeitet und 198 offen,
      when der Worker den Task das nächste Mal ausführt, then
      bearbeitet er das elfte bis zwanzigste und KEIN bereits
      bearbeitetes erneut.
- [x] Given ein Lauf endete vorzeitig, nachdem er 4 von 10 Entwürfen
      geschrieben hatte, when der Worker den Task das nächste Mal
      ausführt, then bleiben diese 4 erhalten und er setzt beim
      fünften unbearbeiteten fort.
- [x] Given ein Lauf ist beendet, when ich den Verlauf lese, then
      erkenne ich, wie viele Entwürfe entstanden sind und wie viele
      Business Requirements noch offen sind.
- [x] Given ein Business Requirement beschreibt etwas, das in diesem
      Repo bereits gebaut ist, when der Worker es bearbeitet, then
      entsteht KEIN Entwurf und der Verlauf sagt warum.
- [x] Given ein Business Requirement widerspricht der Vision des Repos,
      when der Worker es bearbeitet, then entsteht ein Entwurf UND der
      Verlauf nennt den Widerspruch.
- [x] Given ein Business Requirement enthält mehrere voneinander
      unabhängig abnehmbare Funktionen, when der Worker es bearbeitet,
      then entstehen mehrere Entwürfe, die alle auf dasselbe Business
      Requirement verweisen.
- [x] Given alle Business Requirements des Dokuments sind bearbeitet,
      when der Worker den Task ausführt, then entsteht KEIN Entwurf.
- [x] Given im Repo liegt kein Business-Requirements-Dokument, when der
      Worker den Task ausführt, then entsteht KEIN Entwurf und KEIN
      Fehler.
- [x] Given die Umsetzung ist fertig, when ich ins Repo sehe, then
      existiert der Ordner für Business-Requirements-Dokumente und es
      steht beschrieben, wie ein Dokument darin abgelegt wird.
- [x] Given im Repo liegen zwei Business-Requirements-Dokumente, when
      der Worker den Task ausführt, then arbeitet er sie in einer
      festen, nachvollziehbaren Reihenfolge ab.
- [x] Given der Task hat sein Wochenkontingent aufgebraucht, when der
      Worker das Repo an die Reihe nimmt, then entsteht KEIN Entwurf
      und die Arbeit an Bugs und Requirements dieses Repos läuft
      unverändert weiter.

# Constraints

- Ein Business Requirement wird über seine Kennung im Dokument
  angesprochen. Fehlt eine Kennung, nimmt der Worker die Überschrift —
  dann ist ein Umformulieren der Überschrift gleichbedeutend mit einem
  neuen Business Requirement.
- Die Entwürfe gehen nicht direkt in Arbeit. Zwischen Dokument und
  Umsetzung steht meine Freigabe — wie bei jedem Requirement, das ich
  selbst schreibe.
- Wie viele Entwürfe ein Lauf erzeugt, ist begrenzt (10), damit ein
  Lauf nie an das bestehende Zeitlimit eines Claude-Laufs stößt und das
  Repo danach planmäßig an das nächste übergibt.
- Dieser Task hat ein eigenes Wochenkontingent, getrennt von dem für
  Bugs und Requirements (req-044). Ein Dokument mit 208 Business
  Requirements darf die Arbeit an den übrigen Repos nicht verdrängen.
- Der Fortschritt ergibt sich ausschließlich aus den erzeugten
  Entwürfen. Verschiebe oder lösche ich einen Entwurf von Hand, gilt
  das betroffene Business Requirement wieder als offen.

# Out of Scope

- Die Umsetzung der entstandenen Entwürfe. Sie warten auf meine
  Freigabe wie jedes andere Requirement.
- Das Business-Requirements-Dokument selbst schreiben oder ändern. Der
  Worker liest es; es bleibt meines.
- Eine Ansicht in appbaua, um die Entwürfe durchzusehen oder
  freizugeben. Das geschieht im Repo.
- Eine Rückfrage an mich, wenn ein Business Requirement unklar ist. Der
  Worker trifft die Annahme und macht sie sichtbar.
- Mehrere Business Requirements zu einem Entwurf zusammenfassen.
- Eine Benachrichtigung außerhalb der App, wenn Entwürfe bereitliegen.
- Dasselbe für Bugs. Dieses Requirement betrifft Requirements.

# Herkunft

Eigener Wunsch des Betreibers (04.12.2026), ausgehend vom
Business-Requirements-Dokument der App ischenka mit 208 Business
Requirements. Das Dokument wird abgelegt, sobald der Ordner im Repo
existiert — die Mechanik entsteht also vor dem ersten echten Dokument.
