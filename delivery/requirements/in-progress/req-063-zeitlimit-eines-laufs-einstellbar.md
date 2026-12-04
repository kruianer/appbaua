---
id: req-063
title: Das Zeitlimit eines Laufs ist einstellbar, Standard vier Stunden
app: appbaua
area: Worker-Steuerung
priority: normal
created: 2026-12-04
---

# Goal (Why)

Ein Lauf bricht heute nach zwei Stunden ab. Mehrfach hat ein Lauf
länger als drei Stunden gebraucht und genau daran gescheitert — und ein
Abbruch kostet nicht nur die Zeit, sondern wirft das Arbeitspaket zu
den fehlgeschlagenen, wo ich es von Hand wieder hervorholen muss. Zwei
Stunden sind zu knapp, und ich will die Grenze ändern können, ohne auf
ein Deployment zu warten.

# Function (What)

Ich kann in den Einstellungen festlegen, wie lange ein Lauf höchstens
dauern darf. Der Standard sind vier Stunden statt der bisherigen zwei.

Die Einstellung gilt für alle Repos gemeinsam und auch für den Chat.

Ein unsinniger Wert wird abgelehnt; der bisherige bleibt stehen, und
ich erfahre warum.

Ganz ohne Grenze geht es nicht: ein Lauf, der sich festgefressen hat,
muss irgendwann enden.

Woran ein Lauf gescheitert ist, bleibt im Verlauf erkennbar wie bisher
— auch dass es die Zeitgrenze war und welche gerade galt.

# Acceptance Criteria

- [x] Given ich öffne die Einstellungen, when ich nach dem Zeitlimit
      eines Laufs sehe, then kann ich es dort ändern.
- [x] Given appbaua wurde neu aufgesetzt und ich habe nichts
      eingestellt, when ich das Zeitlimit ansehe, then steht dort
      4 Stunden.
- [x] Given das Zeitlimit stand bisher auf 2 Stunden aus einer
      früheren Fassung, when ich nach der Umstellung nachsehe, then
      steht dort 4 Stunden.
- [x] Given ich setze das Zeitlimit auf 6 Stunden, when ein Lauf
      danach beginnt, then wird er nach 6 Stunden abgebrochen und
      nicht früher.
- [ ] Given ich setze das Zeitlimit auf 6 Stunden, when ich im Chat
      eine Frage stelle, then gilt für diesen Lauf ebenfalls
      6 Stunden.
- [x] Given ich trage als Zeitlimit 0 ein, when ich speichere, then
      wird der Wert abgelehnt, der bisherige bleibt stehen, und ich
      sehe einen Hinweis.
- [x] Given ich trage als Zeitlimit 500 Stunden ein, when ich
      speichere, then wird der Wert abgelehnt, der bisherige bleibt
      stehen, und ich sehe einen Hinweis.
- [x] Given ich lasse das Feld leer, when ich speichere, then wird der
      Wert abgelehnt und der bisherige bleibt stehen.
- [x] Given ich trage 10 Minuten ein, when ich speichere, then wird
      der Wert übernommen.
- [x] Given ich trage 12 Stunden ein, when ich speichere, then wird
      der Wert übernommen.
- [x] Given ein Lauf läuft gerade mit dem alten Limit, when ich das
      Limit ändere, then wird dieser Lauf NICHT abgebrochen und
      behält sein bisheriges Limit.
- [x] Given ein Lauf ist an der Zeitgrenze gescheitert, when ich den
      Verlauf lese, then erkenne ich die Zeitüberschreitung als Grund
      und welche Grenze dabei galt.
- [x] Given ich habe das Limit geändert, when ich appbaua neu starte,
      then gilt der geänderte Wert weiter.

# Constraints

- Eine Grenze bleibt zwingend. Zulässig sind 10 Minuten bis 12
  Stunden; ohne Obergrenze könnte ein festgefressener Lauf ein Repo
  tagelang blockieren.
- Die Einstellung gilt für alle Repos gemeinsam. Die Laufzeit hängt an
  der Aufgabe, nicht am Repo.
- Was heute bei einer Zeitüberschreitung mit dem Arbeitspaket
  geschieht, bleibt unverändert: es wandert zu den fehlgeschlagenen
  (bug-002), und fertige Etappen bleiben erhalten (req-036). Dieses
  Requirement ändert nur, wann die Grenze greift.

# Out of Scope

- Ein eigenes Limit je Repo oder je Task-Typ.
- Dass der Worker ein an der Zeitgrenze gescheitertes Paket von selbst
  erneut versucht. Was dabei gilt, steht in req-053.
- Ein Hinweis, bevor die Grenze erreicht wird.
- Die Zeitgrenze aus der laufenden Anzeige heraus verlängern.
- Ein Limit für einen ganzen Durchgang über alle Repos.
- Die Pausen nach Rate-Limit, abgelaufener Anmeldung oder Netzabbruch.
  Das sind eigene Zeiten und bleiben, wie sie sind.

# Herkunft

Eigener Wunsch des Betreibers (04.12.2026), ausgelöst von mehreren
Läufen, die über drei Stunden brauchten und an der Zweistundengrenze
scheiterten.
