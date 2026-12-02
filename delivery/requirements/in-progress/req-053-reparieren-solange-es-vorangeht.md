---
id: req-053
title: Reparieren, solange es vorangeht
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-02
---

# Goal (Why)

Heute hat der Worker bei einer fehlgeschlagenen Prüfung genau einen
Versuch — danach bleibt das Paket liegen, bis ich es bemerke. Ich
erwarte, dass er dranbleibt, solange er vorankommt. Aber er soll nicht
ewig probieren und dabei mein Abo leeren.

# Function (What)

Besteht ein Paket die Prüfung nicht, repariert der Worker und prüft
erneut.

Er macht weiter, solange **weniger Prüfungen fehlschlagen als beim
vorigen Mal**. Bewegt sich zweimal hintereinander nichts, hört er auf —
dann dreht er sich im Kreis.

Unabhängig davon hört er nach **fünf Versuchen** je Paket auf, auch
wenn es vorangeht. Sonst arbeitet er sich bei hundert Fehlern in
hundert Durchläufen voran und verbraucht dabei den Großteil des Abos.

Gibt er auf, bleibt das Paket liegen wie bisher, und im Verlauf steht,
woran es lag: zu wenig Fortschritt oder die Obergrenze.

# Acceptance Criteria

- [x] Given beim ersten Lauf schlagen 12 Prüfungen fehl und nach der
      Reparatur nur noch 5, when der Worker weitermacht, then
      unternimmt er einen weiteren Versuch.
- [x] Given zwei Versuche hintereinander lassen die Zahl der
      fehlschlagenden Prüfungen unverändert, when der zweite endet,
      then hört der Worker auf.
- [x] Given der Worker hat fünf Versuche an einem Paket unternommen
      und es sind noch Prüfungen offen, when der fünfte endet, then
      hört er auf — auch wenn die Zahl zuletzt gesunken ist.
- [ ] Given der Worker hat aufgegeben, when ich den Verlauf ansehe,
      then steht dort, ob es am fehlenden Fortschritt oder an der
      Obergrenze lag.
- [ ] Given der Worker hat aufgegeben, when ich ins Repo sehe, then
      liegt das Paket dort, wo auch heute ein gescheitertes Paket
      liegt.
- [x] Given alle Prüfungen bestehen nach dem dritten Versuch, when der
      Lauf endet, then wird das Paket ausgeliefert.
- [ ] Given ein Paket hat fünf Versuche verbraucht, when der Worker
      danach ein anderes Paket bearbeitet, then stehen diesem wieder
      fünf Versuche zur Verfügung.
- [ ] Given der Worker repariert ein Paket in drei Versuchen, when ich
      das Wochenbudget dieses Repos ansehe, then zählen die
      Reparaturversuche NICHT als eigene Pakete.

# Constraints

- Fortschritt wird an der Zahl der fehlschlagenden Prüfungen gemessen,
  nicht am Fehlertext. Ein gleicher Text kann eine andere Ursache
  haben.
- Die Obergrenze von fünf gilt je Paket, nicht je Nacht oder je Repo —
  sonst blockiert ein zähes Paket alle anderen.
- Das Wochenbudget je Repo (req-044) zählt abgearbeitete Pakete. Ein
  Paket mit fünf Reparaturversuchen bleibt ein Paket.

# Out of Scope

- Ein Wiederaufgreifen des Pakets in der nächsten Nacht. Wer aufgibt,
  gibt für diesen Lauf auf.
- Reparaturversuche bei einem Repo, dessen Werkzeug fehlt — dort wird
  gar nicht erst geprüft (req-052).
- Eine Einstellung, mit der ich die Obergrenze je Repo ändern kann.
- Eine Benachrichtigung außerhalb der App, wenn ein Paket aufgegeben
  wird.

# Herkunft

Analyse `delivery/analyze-feedback/af-001-worker-autonomie.md`,
Befund 7, Kandidat 1.
