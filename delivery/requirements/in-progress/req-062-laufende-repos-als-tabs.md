---
id: req-062
title: Die laufenden Repos stehen als Tabs zum Wischen
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-04
---

# Goal (Why)

Arbeitet der Worker an mehreren Repos gleichzeitig (req-061), stehen
die laufenden Repos untereinander. Bei drei Läufen passt das; bei fünf
muss ich scrollen und sehe nie einen Lauf vollständig. Am Telefon will
ich mit dem Finger zwischen ihnen wechseln, statt zu suchen.

# Function (What)

Laufen mehrere Repos gleichzeitig, bekommt jedes seinen eigenen Tab in
der Aktivitätsanzeige. Ich wische mit dem Finger nach links oder rechts
und sehe, woran der Worker in diesem Repo gerade arbeitet.

Welche Repos gerade laufen, ist auf einen Blick erkennbar, ohne zu
wischen.

Läuft nur ein Repo, brauche ich keine Tabs — dann sieht die Anzeige aus
wie heute.

Endet ein Lauf, verschwindet sein Tab. Beginnt einer, kommt sein Tab
dazu. Ich muss die Seite dafür nicht neu laden.

# Acceptance Criteria

- [x] Given der Worker arbeitet an drei Repos gleichzeitig, when ich
      die Aktivitätsanzeige öffne, then sehe ich drei Tabs mit den
      Namen der Repos.
- [x] Given drei Tabs sind sichtbar, when ich auf dem Telefon nach
      links wische, then sehe ich den Lauf des nächsten Repos.
- [x] Given ich sehe den Tab eines Repos, when ich ihn ansehe, then
      erkenne ich Repo, Aufgabe und seit wann der Lauf läuft.
- [x] Given der Worker arbeitet an genau einem Repo, when ich die
      Aktivitätsanzeige öffne, then sehe ich KEINE Tabs.
- [x] Given der Worker arbeitet an keinem Repo, when ich die
      Aktivitätsanzeige öffne, then sehe ich KEINE Tabs und einen
      Hinweis, dass gerade nichts läuft.
- [x] Given drei Läufe laufen und einer endet, when ich die geöffnete
      Anzeige ansehe, ohne sie neu zu laden, then sind nur noch zwei
      Tabs da.
- [x] Given zwei Läufe laufen und ein dritter beginnt, when ich die
      geöffnete Anzeige ansehe, ohne sie neu zu laden, then ist ein
      dritter Tab dazugekommen.
- [x] Given ich habe den Tab des Repos "CellarVoice" ausgewählt und ein
      anderer Lauf endet, when ich die Anzeige ansehe, then ist
      "CellarVoice" weiterhin ausgewählt.
- [x] Given ich habe einen Tab ausgewählt und dessen Lauf endet, when
      ich die Anzeige ansehe, then ist ein noch laufender Tab
      ausgewählt und die Anzeige bleibt lesbar.
- [ ] Given fünf Läufe laufen, when ich die Anzeige auf dem Telefon
      öffne, then sind die Tabs erreichbar, ohne dass die Namen
      abgeschnitten unlesbar werden.
- [x] Given ich sehe die Anzeige auf dem Laptop, when fünf Läufe
      laufen, then kann ich den Tab ohne Wischen mit einem Klick
      wechseln.

# Constraints

- Die Anzeige ist nur eine andere Darstellung derselben Information.
  Sie verändert nicht, was der Worker tut, und startet oder beendet
  keinen Lauf.
- Was in einem Tab steht, entspricht dem, was die Anzeige heute für
  einen einzelnen Lauf zeigt.

# Out of Scope

- Einen Lauf aus der Anzeige heraus abbrechen oder anhalten.
- Die Schritte eines Laufs im Tab mitlaufen lassen — das ist bereits
  Gegenstand von req-049 und req-051.
- Der Verlauf. Er bleibt, wie er ist.
- Eine Tab-Anzeige für den Chat.
- Mehrere Läufe gleichzeitig nebeneinander darstellen.
- Die Reihenfolge der Tabs selbst festlegen.

# Herkunft

Eigener Wunsch des Betreibers (04.12.2026), zweiter Teil von req-061.
