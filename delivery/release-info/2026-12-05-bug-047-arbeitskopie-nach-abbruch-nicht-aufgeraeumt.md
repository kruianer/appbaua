---
repo: AppBaua
package: bug-047-arbeitskopie-nach-abbruch-nicht-aufgeraeumt
date: 2026-12-05
---
Wenn ein Lauf mittendrin abbricht, zum Beispiel weil der Worker bei einem Deploy neu startet, ist das Repo danach nicht mehr für alle weiteren Aufgaben blockiert. Der nächste Lauf räumt die halbfertige Arbeit selbst weg und macht normal weiter. Bemerken wirst du das nur, wenn es passiert: Dann steht im Verlauf beim nächsten Lauf dieses Repos „Liegengebliebenes eines abgebrochenen Laufs verworfen“ mit den betroffenen Dateien. Ein Eingriff von Hand ist nicht mehr nötig.
