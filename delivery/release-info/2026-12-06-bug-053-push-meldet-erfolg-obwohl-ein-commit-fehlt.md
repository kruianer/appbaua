---
repo: AppBaua
package: bug-053-push-meldet-erfolg-obwohl-ein-commit-fehlt
date: 2026-12-06
---
Der Worker meldet einen Lauf nur noch als erfolgreich und „auf dev gepusht“, wenn wirklich alle Änderungen des Laufs auf dem Server angekommen sind. Fehlt etwas, steht der Lauf als Fehler im Verlauf, mit dem Namen der fehlenden Änderung. Außerdem sehen Sie bei jedem Push, wie viele Änderungen hochgeladen wurden, z.B. „(2 Commits)“. So fällt ein fehlender Commit beim Lesen sofort auf.
