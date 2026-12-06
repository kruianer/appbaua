---
repo: AppBaua
package: bug-051-nachweis-prueft-dev-waehrend-der-code-im-worktree-liegt
date: 2026-12-06
---
Fertige Arbeit wird jetzt immer auf dem Weg nach dev mitgenommen, auch wenn ein Lauf sie auf einem eigenen Zweig abgelegt hat. Sie landet also nicht mehr als „fehlgeschlagen“ im Verlauf, nur weil die Prüfung in dev sie nicht sehen konnte. Lässt sich die Arbeit nicht automatisch übernehmen, nennt der Verlauf, wo sie gesichert liegt. Eine Aufgabe, die als fehlgeschlagen abgelegt wird, verschwindet dabei nicht mehr.
