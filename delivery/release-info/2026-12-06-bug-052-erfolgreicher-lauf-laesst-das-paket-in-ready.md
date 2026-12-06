---
repo: AppBaua
package: bug-052-erfolgreicher-lauf-laesst-das-paket-in-ready
date: 2026-12-06
---
Ein Paket, an dem der Worker gerade arbeitet, wird nicht mehr nebenbei auf den alten Stand zurückgesetzt, wenn er die Liste „Nächste Aktivitäten“ auffrischt. Genau dadurch lagen fertig gemeldete Aufgaben wieder in der Warteschlange und wurden Nacht für Nacht neu bearbeitet. Du merkst es daran, dass eine als erledigt gemeldete Aufgabe auch wirklich aus der Warteschlange verschwindet und die Schlange kürzer wird.
