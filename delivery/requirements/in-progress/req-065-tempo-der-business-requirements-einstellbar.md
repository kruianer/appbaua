---
id: req-065
title: Das Tempo der Business-Requirements-Verarbeitung ist einstellbar
app: appbaua
area: Worker-Steuerung
priority: normal
created: 2026-12-05
changes: req-060
---

# Goal (Why)

Für die App ischenka warten 205 Business Requirements auf Entwürfe. Im
heutigen Tempo — zehn je Lauf, fünf Läufe pro Woche — dauert das vier
bis fünf Wochen, und ich kann daran nichts ändern, ohne auf ein
Deployment zu warten. Ich will selbst entscheiden, wie schnell ein
Dokument durchläuft: zügig, wenn ich auf die Entwürfe warte, langsam,
wenn mein Rate-Limit knapp ist.

# Function (What)

Ich kann in den Einstellungen festlegen, wie viele Läufe der Task für
Business Requirements pro Woche und Repo bekommt und wie viele davon
am selben Tag stattfinden dürfen.

Beides gilt für alle Repos gemeinsam.

Ein unsinniger Wert wird abgelehnt; der bisherige bleibt stehen, und
ich erfahre warum.

Die Begrenzung auf höchstens einmal pro Tag entfällt für diesen Task.
Für die übrigen wiederkehrenden Aufgaben — Doku, Security, Ideen,
Code-Review — bleibt sie, wie sie ist: Sie prüfen einen Zustand, der
sich nicht mehrmals am Tag ändert.

Wie viele Business Requirements ein einzelner Lauf bearbeitet, bleibt
bei zehn.

# Acceptance Criteria

- [x] Given ich öffne die Einstellungen, when ich nach dem Tempo für
      Business Requirements sehe, then kann ich Läufe pro Woche und
      Läufe pro Tag dort ändern.
- [x] Given appbaua wurde neu aufgesetzt und ich habe nichts
      eingestellt, when ich die Werte ansehe, then stehen dort 20 pro
      Woche und 4 pro Tag.
- [x] Given die Werte standen bisher auf 5 pro Woche aus einer früheren
      Fassung, when ich nach der Umstellung nachsehe, then stehen dort
      20 pro Woche und 4 pro Tag.
- [x] Given ich setze 4 Läufe pro Tag und der Task war heute dreimal
      erfolgreich, when der Worker das Repo erneut an die Reihe nimmt,
      then läuft er ein viertes Mal.
- [x] Given ich setze 4 Läufe pro Tag und der Task war heute viermal
      erfolgreich, when der Worker das Repo erneut an die Reihe nimmt,
      then läuft er NICHT noch einmal.
- [x] Given ich setze 20 Läufe pro Woche und der Task war diese Woche
      zwanzigmal erfolgreich, when der Worker das Repo an die Reihe
      nimmt, then läuft er NICHT und die Bugs und Requirements dieses
      Repos werden unverändert weiter bearbeitet.
- [x] Given ich trage 0 oder 51 Läufe pro Woche ein, when ich
      speichere, then wird der Wert abgelehnt, der bisherige bleibt
      stehen, und ich sehe einen Hinweis.
- [x] Given ich trage 0 oder 9 Läufe pro Tag ein, when ich speichere,
      then wird der Wert abgelehnt und der bisherige bleibt stehen.
- [x] Given ich lasse ein Feld leer, when ich speichere, then wird der
      Wert abgelehnt und der bisherige bleibt stehen.
- [x] Given der Worker hat heute zwei Läufe für Business Requirements
      gemacht, when ich den Verlauf lese, then erkenne ich beide als
      eigene Einträge.
- [x] Given ich habe die Werte geändert, when ich appbaua neu starte,
      then gelten die geänderten weiter.
- [x] Given der Task für Doku, Security, Ideen oder Code-Review war
      heute in einem Repo erfolgreich, when der Worker dieses Repo
      erneut an die Reihe nimmt, then läuft dieser Task heute NICHT
      noch einmal.
- [x] Given ich setze die Läufe pro Tag auf 1, when der Worker das Repo
      mehrfach an die Reihe nimmt, then verhält sich der Task wie
      bisher.

# Constraints

- Grenzen bleiben zwingend: 1 bis 50 Läufe pro Woche, 1 bis 8 pro Tag.
  Fünfzig Wochenläufe sind fünfhundert Entwürfe — mehr, als ein
  Dokument enthält; acht Läufe am Tag sind das, was im Zeitlimit eines
  Laufs (req-063) überhaupt zu schaffen ist.
- Die Werte gelten für alle Repos gemeinsam. Das Tempo hängt am
  Dokument, nicht am Repo.
- Das Wochenkontingent dieses Tasks bleibt getrennt vom Wochenbudget
  für Bugs und Requirements (req-044) — es wird weder darauf
  angerechnet noch dagegen.
- Zehn Business Requirements je Lauf bleiben unverändert (req-060).
- Die Begrenzung auf einmal pro Tag entfällt NUR für diesen Task.

# Out of Scope

- Wie viele Business Requirements ein einzelner Lauf bearbeitet.
- Ein eigenes Tempo je Repo.
- Die Begrenzung auf einmal pro Tag für andere Task-Typen aufheben.
- Das Tempo automatisch an das verbleibende Rate-Limit anpassen.
- Eine Vorschau, wie lange ein Dokument im eingestellten Tempo
  brauchen wird.
- Das Wochenbudget für Bugs und Requirements (req-044).

# Herkunft

Eigener Wunsch des Betreibers (05.12.2026), nachdem sich beim ersten
echten Dokument (205 Business Requirements für ischenka) zeigte, dass
das Tempo aus req-060 vier bis fünf Wochen bedeutet und im Code
festliegt. Die Tagesregel kam dabei als zweite, bisher unbemerkte
Bremse zum Vorschein: ohne sie zu lösen, wäre ein höheres
Wochenkontingent wirkungslos geblieben.
