---
repo: AppBaua
package: bug-046-freier-platz-bleibt-bis-zum-ende-des-durchgangs-leer
date: 2026-12-05
---
Gibst du in einem Repo Arbeit frei, während der Worker an anderen Repos arbeitet, wartet sie nicht mehr bis zum Ende aller laufenden Arbeiten. Ist einer der gleichzeitigen Plätze frei, fängt der Worker spätestens nach etwa fünf Minuten damit an. Das merkst du daran, dass das Repo schon während der anderen Läufe in der Aktivitätsanzeige auftaucht.
