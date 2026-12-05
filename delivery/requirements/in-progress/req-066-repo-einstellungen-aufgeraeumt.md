---
id: req-066
title: Die Einstellungen eines Repos sind auf Telefon und Tablet übersichtlich
app: appbaua
area: Worker-Steuerung
priority: normal
created: 2026-12-05
changes: req-030
---

# Goal (Why)

Klappe ich auf dem iPhone oder iPad ein Repo auf, stehen alle
Einstellungen — umstellen, Modell, Wochenbudget, überwachen,
Selbstauftrag — in einer durchlaufenden Reihe, die umbricht, wo gerade
der Platz endet. Was zusammengehört, steht auseinander; die Meldung nach
dem Umstellen hängt als Text hinter den Schaltern. Beim Wochenbudget
weiß ich nicht, was ich eintragen soll: Da steht eine Zahl und sonst
nichts.

# Function (What)

Die Einstellungen eines aufgeklappten Repos stehen als beschriftete
Zeilen untereinander: links, worum es geht, rechts der Schalter oder
das Eingabefeld. Auf dem Tablet und am Rechner stehen zwei solche
Zeilen nebeneinander, auf dem Telefon eine.

Beim Wochenbudget steht, was die Zahl bedeutet und was ein leeres Feld
bedeutet. Wie viel davon diese Woche verbraucht ist, steht als eigene
Angabe, nicht angehängt.

Das Umstellen auf den appbaua-Standard ist von den Einstellungen
abgesetzt: Es ist eine Handlung, keine Einstellung. Was dabei
herauskam, erscheint darunter als eigener Block — auch wenn es mehrere
Zeilen sind.

# Acceptance Criteria

- [x] Given ich klappe auf dem iPhone ein Repo auf, when ich es ansehe,
      then steht jede Einstellung in einer eigenen Zeile mit ihrer
      Beschriftung.
- [x] Given ich klappe auf dem iPhone ein Repo auf, when ich es ansehe,
      then ist KEINE Beschriftung abgeschnitten und KEIN seitliches
      Rollen nötig.
- [x] Given ich klappe auf dem iPad ein Repo auf, when ich es ansehe,
      then stehen zwei Einstellungen nebeneinander.
- [ ] Given ich sehe das Feld für das Wochenbudget, when ich es ansehe,
      then steht dabei, dass die Zahl Bugs und Requirements pro Woche
      begrenzt.
- [ ] Given das Feld für das Wochenbudget ist leer, when ich es ansehe,
      then erkenne ich, dass dann kein Budget gilt.
- [ ] Given für ein Repo ist ein Wochenbudget von 10 eingetragen und
      3 Läufe sind verbraucht, when ich das Repo aufklappe, then sehe
      ich, dass 3 von 10 verbraucht sind.
- [ ] Given für ein Repo ist KEIN Wochenbudget eingetragen, when ich
      das Repo aufklappe, then steht dort KEINE Verbrauchsangabe.
- [x] Given ich klappe ein Repo auf, when ich es ansehe, then ist der
      Knopf zum Umstellen von den Einstellungen räumlich abgesetzt.
- [x] Given ich habe ein Repo umgestellt, when die Meldung erscheint,
      then steht sie unter dem Knopf als eigener Block und NICHT in
      derselben Zeile wie ein Schalter.
- [x] Given die Meldung nach dem Umstellen ist mehrere Zeilen lang,
      when ich sie auf dem iPhone lese, then ist jede Zeile
      vollständig lesbar.
- [x] Given das Umstellen ist fehlgeschlagen, when ich die Meldung
      lese, then erkenne ich an ihrer Darstellung, dass es ein Fehler
      war.
- [ ] Given ich ändere auf dem iPhone das Wochenbudget, when ich das
      Feld verlasse, then ist der Wert gespeichert.
- [ ] Given ich schalte auf dem iPhone "überwachen" oder
      "Selbstauftrag" um, when ich die Seite neu lade, then ist die
      Änderung erhalten.
- [ ] Given ein Repo ist aufgeklappt, when ich ein anderes aufklappe,
      then ist nur noch das zweite offen.
- [ ] Given ich sehe die Liste der Repos, when kein Repo aufgeklappt
      ist, then sieht sie aus wie bisher.

# Constraints

- Es bleibt ein Layout für alle Geräte, das sich an die Breite
  anpasst — nicht zwei getrennte Oberflächen, die auseinanderlaufen
  können.
- Welche Einstellungen es gibt und was sie bewirken, ändert sich
  nicht: umstellen (req-012), Modell (req-028), Wochenbudget
  (req-044), überwachen (req-032), Selbstauftrag (req-047).
- Die Farben, Abstände und Schriftgrößen der App bleiben gültig; es
  entstehen keine neuen.

# Out of Scope

- Neue Einstellungen für ein Repo.
- Die Liste der Repos im eingeklappten Zustand.
- Die Reihenfolge der Repos ändern.
- Eine eigene Seite für die Einstellungen eines Repos.
- Die Einstellungen der Task-Typen.
- Was das Wochenbudget zählt (req-044) oder wie es wirkt.
- Eine Erklärung zu den übrigen Einstellungen. Nur beim Wochenbudget
  ist unklar, was einzutragen ist.

# Herkunft

Eigener Wunsch des Betreibers (05.12.2026) nach dem Gebrauch auf iPhone
und iPad: alle Einstellungen stehen heute in einer umbrechenden Reihe
(`flexWrap` in einem einzigen Flexbox), die Meldung nach dem Umstellen
hängt als weiteres Element darin, und das Wochenbudget-Feld trägt keine
Einheit.
