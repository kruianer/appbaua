---
title: Bestellen
status: draft
screens: [karte, drink-detail, bestellliste]
---

# Bestellen

Gäste wählen am Handy einen Drink und bestellen ihn an der Hausbar.

## So funktioniert es

- Der Gast öffnet die Karte des Abends über den QR-Code am Tisch.
- Ein Tipp auf einen Drink zeigt Zutaten und Foto, ein zweiter bestellt.
- Der Gastgeber sieht die Bestellung sofort in seiner Liste.

## Regeln

- Bestellbar ist nur, wofür alle Zutaten vorrätig sind.
- Gäste brauchen kein Login, nur einen Namen.
- Stornieren geht, solange die Bestellung nicht in Arbeit ist.

## Angaben

- Drink: Auswahl aus der Karte, Pflicht
- Name des Gasts: Text, Pflicht
- Sonderwunsch: Text, freiwillig, höchstens 80 Zeichen

## Beispiele

- Anna bestellt einen Negroni. Er erscheint beim Gastgeber als „neu".
- Der Gin ist aus. Negroni ist ausgegraut mit dem Hinweis „heute nicht".
- Anna storniert, nachdem ihr Drink in Arbeit ist. Das geht nicht mehr.

## Bewusst nicht

- Keine Preise, keine Bezahlung.

## Bildschirme

- karte, drink-detail, bestellliste

## Technisch

- Bestellungen als eigene Tabelle, nicht als JSON-Feld am Event.
- Live-Aktualisierung per Polling, kein WebSocket.
