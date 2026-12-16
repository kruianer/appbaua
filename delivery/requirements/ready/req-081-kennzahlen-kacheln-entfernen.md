---
id: req-081
title: Die vier Kennzahlen-Kacheln verschwinden aus der Aktivität
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-16
changes: req-005
---

# Ziel (Warum)

Die vier Kacheln auf der Aktivitätsseite sehe ich nie an. Sie nehmen
Platz weg über dem, was mich wirklich interessiert: was gerade läuft und
was als Nächstes drankommt.

# Funktion (Was)

Die vier Kacheln „Heute", „Aktive Repos", „Fällige Typen" und „Letzter
Fehler" fallen ersatzlos weg. An ihrer Stelle steht nichts Neues — die
Warteliste rückt nach oben.

Alles andere auf der Seite bleibt, wie es ist: die Worker-Statuszeile mit
ihrem Punkt, die Reiter der laufenden Repos samt Live-Ausgabe und die
Warteliste.

Was die App eigens für diese Kacheln gezählt und mitgeschickt hat, fällt
mit weg. Zählungen und Abfragen, die auch anderswo gebraucht werden,
bleiben unverändert.

# Abnahmekriterien

- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann sehe ich
      keine Kachel „Heute".
- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann sehe ich
      keine Kachel „Aktive Repos".
- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann sehe ich
      keine Kachel „Fällige Typen".
- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann sehe ich
      keine Kachel „Letzter Fehler".
- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann steht die
      Warteliste unmittelbar unter dem Worker-Status.
- [ ] Gegeben ein laufender Worker mit zwei gleichzeitigen Läufen, wenn
      ich die Aktivitätsseite öffne, dann sehe ich weiterhin die Reiter
      der beiden Repos mit ihrer Live-Ausgabe.
- [ ] Gegeben ein pausierter Worker, wenn ich die Aktivitätsseite öffne,
      dann sehe ich weiterhin die Statuszeile mit „Pause".
- [ ] Gegeben die Zustandsseite mit den System-Kacheln, wenn ich sie
      öffne, dann passiert NICHT, dass dort Kacheln fehlen.
- [ ] Gegeben die Aktivitätsseite, wenn ich sie öffne, dann passiert
      NICHT, dass an der Stelle der Kacheln ein leerer Bereich oder ein
      Platzhalter steht.

# Constraints

- req-005 hatte zwei Teile: die Worker-Statusanzeige und die vier
  Kacheln. Nur die Kacheln fallen weg; die Statusanzeige bleibt
  vollständig erhalten.
- Die Kachel-Darstellung selbst wird weiter gebraucht (System-Kacheln auf
  der Zustandsseite, req-009) und darf nicht entfernt werden.

# Out of Scope

- Die System-Kacheln auf der Zustandsseite (Speicher, Last, Platte) —
  die bleiben.
- Eine neue Ansicht für die Zahlen an anderer Stelle: Sie werden nicht
  verschoben, sondern fallen weg.
- Änderungen an der Warteliste selbst (siehe req-079).
- Änderungen am Verlauf.
