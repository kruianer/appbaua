---
id: req-078
title: Jedes Repo hat seine eigene Farbe in Aktivität und Verlauf
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-16
changes: req-062
---

# Ziel (Warum)

Arbeitet der Worker an mehreren Repos gleichzeitig, sehen die Reiter
alle gleich aus — ich lese jedes Mal die Namen, statt die Repos zu
erkennen. Und im Verlauf steht, mit wem ein Lauf gleichzeitig lief, als
Wortkette zum Lesen. Ich will auf einen Blick sehen, welches Repo wo
arbeitet.

# Funktion (Was)

Jedes Repo hat eine Farbe. Sie ist beim ersten Mal schon da — aus dem
Namen vorbelegt — und ich kann sie in den Repo-Einstellungen aus einer
festen Palette von zwölf Tönen ändern. Mehrere Repos dürfen denselben
Ton haben.

In der Aktivität trägt jeder Reiter einen Punkt in der Farbe seines
Repos; der Punkt pulst, solange dieser Lauf arbeitet. Läuft nur ein
Repo, gibt es weiterhin keine Reiter — die Farbe steht dann als Streifen
am Rand der Anzeige.

Im Verlauf trägt jede Karte links einen Streifen in der Farbe ihres
Repos, und „gleichzeitig mit" nennt die Nachbarn nicht mehr als Text,
sondern als einzelne Marken, jede in der Farbe ihres Repos.

Neben jeder Farbe steht immer der Repo-Name. Die Farbe ordnet zu, sie
bewertet nicht: Ob ein Lauf gelang oder scheiterte, sagt weiterhin
allein die Statusmarke.

# GUI

- Attrappe: `delivery/design/mockups/aktivitaet-und-verlauf-farbe-je-repo.html`
- Verbindlichkeit: eng folgen

# Abnahmekriterien

- [x] Gegeben die Repo-Einstellungen von „ischenka", wenn ich sie öffne,
      dann steht dort eine Farbe zur Auswahl, die bereits einen Wert hat.
- [x] Gegeben die Farbauswahl eines Repos, wenn ich sie öffne, dann stehen
      genau zwölf Töne zur Wahl.
- [x] Gegeben „ischenka" mit dem Ton „Türkis", wenn ich „Koralle" wähle und
      speichere, dann zeigt die Aktivität den Punkt von „ischenka" in
      Koralle, ohne dass ich die Seite neu lade.
- [x] Gegeben „ischenka" hat den Ton „Türkis", wenn ich „uftischa"
      ebenfalls „Türkis" gebe, dann wird das gespeichert, und es
      erscheint keine Warnung.
- [x] Gegeben drei gleichzeitig laufende Repos, wenn ich die Aktivität
      ansehe, dann trägt jeder der drei Reiter einen Punkt in der Farbe
      seines Repos.
- [x] Gegeben ein laufender Reiter, wenn ich ihn ansehe, dann pulst sein
      Punkt; gegeben „Bewegung reduzieren" ist am Gerät eingeschaltet,
      dann steht der Punkt still.
- [x] Gegeben genau ein laufendes Repo, wenn ich die Aktivität ansehe,
      dann steht links an der Anzeige ein Streifen in der Farbe dieses
      Repos, und es gibt keine Reiter.
- [x] Gegeben ein Verlaufseintrag von „appbaua", wenn ich ihn ansehe,
      dann trägt seine Karte links einen Streifen in der Farbe von
      „appbaua".
- [x] Gegeben ein Verlaufseintrag, der gleichzeitig mit „uftischa" und
      „knipsa" lief, wenn ich ihn ansehe, dann stehen dort zwei einzelne
      Marken „uftischa" und „knipsa", jede in der Farbe ihres Repos.
- [x] Gegeben ein Repo, das neu hinzukommt, wenn es zum ersten Mal läuft,
      dann hat sein Reiter bereits einen Farbpunkt.
- [x] Gegeben ein gescheiterter Lauf von „uftischa", wenn ich ihn im
      Verlauf ansehe, dann passiert NICHT, dass seine Karte oder sein
      Streifen rot wird; rot ist allein die Statusmarke „Fehler".
- [x] Gegeben irgendeine Stelle in Aktivität oder Verlauf, an der eine
      Repo-Farbe steht, wenn ich sie ansehe, dann passiert NICHT, dass
      die Farbe allein steht — der Repo-Name steht daneben.

# Constraints

- Die Töne liegen auf gleicher Helligkeit und Sättigung, damit kein Repo
  lauter wirkt als ein anderes.
- Die Farbe wird je Repo gespeichert und bleibt erhalten, wenn Repos
  hinzukommen, wegfallen oder umsortiert werden.

# Out of Scope

- Die Farbe an anderen Stellen der App, an denen Repo-Namen vorkommen
  (Chat, Zustandsseite, Geheimnisse) — dieses Requirement betrifft nur
  Aktivität und Verlauf.
- Die Repo-Favicons aus req-050: Sie bleiben, wo sie heute sind, und
  treten in Aktivität und Verlauf nicht neben die Farbpunkte.
- Eigene Farbwerte außerhalb der zwölf Töne.
- Ein Filter oder eine Sortierung nach Farbe.
