---
id: bug-051
app: appbaua
req: req-059
priority: normal
created: 2026-12-06
---

# Beobachtet

Mitdenkas req-051 („Postfach aufräumen") war fertig gebaut: 8 Commits,
2507 neue Zeilen, `lib/plugins/tidy.ts` mit 856 Zeilen, 918 Zeilen
Tests, volle Suite grün (54 Dateien, 1047 Tests). Trotzdem landete das
Paket in `failed/`. Der Verlauf sagt, warum:

> **Stand:** Das Meta-Tag `mitdenka-commit` auf `/login` zeigt 8d3da67,
> dev liefert also den gepushten Stand aus. In diesem Stand ist req-051
> aber nicht umgesetzt; die Umsetzung liegt nur auf dem lokalen Branch
> `req-051-wip`, nicht in `dev`.
>
> **Kriterien 1–8:** nicht erfüllbar, weil der Code dafür in 8d3da67
> fehlt und alle sechs Fähigkeiten grau sind.

Der Lauf hat in einem Worktree auf dem Branch `req-051-wip` gearbeitet,
dann aber gegen die dev-Umgebung geprüft — wo sein Code naturgemäß nicht
lag. Der Nachweis war damit von Anfang an unmöglich, unabhängig von der
Qualität der Arbeit.

Zwei weitere Blockaden kamen hinzu:

- **Kein Nachweis-Zugang:** „Im Browser geprüft habe ich sie nicht, weil
  ich ohne Nachweis-Schlüssel nicht hinter die Anmeldung komme (alles
  antwortet mit 401)." Das ist das offene `PROOF_ACCESS_KEY` aus bug-045
  — solange es fehlt, scheitert jeder UI-Nachweis.
- **`systemblick` erreichte die dev-Datenbank nicht:** „Docker antwortet
  nicht", deshalb blieben Journal und Migration ungeprüft.

Nebenbei: Das .md konnte nicht nach `failed/` verschoben werden, weil es
den Ordner in Mitdenka nicht gab —

```
Error: ENOENT: no such file or directory, rename
'…/in-progress/req-051-postfach-aufraeumen.md' ->
'…/failed/req-051-postfach-aufraeumen.md'
```

Das .md lag danach in keinem Ordner: nicht in `in-progress/`, nicht in
`failed/`.

# Erwartet

Der Nachweis muss den Stand prüfen, der die Arbeit enthält. Entweder
pusht der Lauf seinen Branch nach `dev`, bevor er nachweist (so ist
req-059 gedacht: „pusht der Worker den Stand nach `dev`"), oder er
erkennt, dass der eigene Stand nicht ausgeliefert wird, und behandelt
das wie „dev ist nicht erreichbar" — nicht wie ein inhaltliches
Scheitern der Kriterien.

Ein Nachweis, der nur am fehlenden Zugang scheitert, ist laut CLAUDE.md
ausdrücklich kein Fehlschlag („scheitert der Nachweis NUR am fehlenden
Zugang, ist das Requirement nicht fehlgeschlagen"). Hier war genau das
der Fall, und das Paket landete trotzdem in `failed/`.

Fehlt der `failed/`-Ordner, muss er angelegt werden — ein Paket darf
nicht dadurch verschwinden, dass sein Zielordner nicht existiert.

# Hinweis

Die Arbeit ist nicht verloren: Branch `req-051-wip` in der Arbeitskopie
des Worker-Containers hat alle 8 Commits und merget konfliktfrei auf
dev (`git merge-tree` findet null Konflikte, obwohl dev inzwischen 18
Commits voraus ist). req-051 liegt wieder in `ready/`.
