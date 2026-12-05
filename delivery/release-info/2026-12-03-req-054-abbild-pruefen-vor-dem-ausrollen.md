---
repo: AppBaua
package: req-054-abbild-pruefen-vor-dem-ausrollen
date: 2026-12-03
---
Eine neue Fassung des Workers wird nur noch ausgerollt, wenn sie alle Werkzeuge hat, die deine Repos brauchen. Fehlt eines, arbeitet der bisherige Worker einfach weiter, statt mittendrin liegen zu bleiben. Der Deploy-Lauf auf GitHub wird dann rot und nennt das fehlende Werkzeug. Änderungen an der App selbst kommen trotzdem raus. Bei jedem Deploy mit neuer Worker-Fassung zeigt die Zusammenfassung des Laufs, welche Werkzeuge geprüft wurden.
