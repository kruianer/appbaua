---
repo: AppBaua
package: bug-052-erfolgreicher-lauf-laesst-das-paket-in-ready
date: 2026-12-06
---
Ein Paket, das der Worker als erledigt meldet, liegt jetzt wirklich unter „erledigt“ und kommt nicht Nacht für Nacht wieder dran. Klappt das Ablegen nicht, steht das als Fehler im Verlauf und nicht mehr als Erfolg. Bearbeitet der Worker ein Paket, das er schon einmal als fertig gemeldet hat, zeigt der Verlauf eine Warnung. Daran sehen Sie sofort, wenn sich etwas im Kreis dreht.
