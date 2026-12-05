---
repo: AppBaua
package: bug-050-worker-committet-auf-den-default-branch
date: 2026-12-05
---
Hat ein Repo keinen Arbeits-Branch `dev`, weicht der Worker nicht mehr still auf den Hauptzweig aus. Er fängt dort nicht an und schreibt einmal am Tag „Kein Arbeits-Branch“ samt Abhilfe in den Verlauf. Damit das Repo wieder bearbeitet wird, legen Sie dort den Branch `dev` an oder nennen ihn in der DevOps-Datei. Fertige Arbeit, die ein früherer Lauf nicht hochladen konnte, wirft der Worker nicht mehr weg, sondern lädt sie beim nächsten Mal nach. Und Entwürfe, die nicht hochgeladen wurden, stehen im Verlauf nicht mehr als „warten auf Freigabe“.
