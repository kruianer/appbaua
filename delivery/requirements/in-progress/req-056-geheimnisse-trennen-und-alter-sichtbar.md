---
id: req-056
title: Geheimnisse für dev und prod trennen, Alter sichtbar machen
app: appbaua
area: Zugang & Sicherheit
priority: normal
created: 2026-12-02
---

# Goal (Why)

Auf dem Rechner liegen 46 Zugangsschlüssel und Passwörter, und
mindestens fünf davon sind in dev und prod identisch. Wird einer davon
in dev bekannt, ist prod mit betroffen. Außerdem weiß niemand, wann
etwas davon zuletzt gewechselt wurde — es gibt kein Datum und keine
Übersicht.

# Function (What)

Jedes Geheimnis existiert getrennt für dev und prod. Kein Wert wird von
beiden Umgebungen geteilt.

Zu jedem Geheimnis ist festgehalten, wann es zuletzt gesetzt wurde.

In appbaua sehe ich eine Übersicht: welche Geheimnisse es gibt, zu
welcher App und Umgebung sie gehören, und wie alt sie sind. Der Wert
selbst steht dort nie — nur der Name und das Datum.

# Acceptance Criteria

- [x] Given ich öffne die Übersicht, when sie erscheint, then sehe ich
      zu jedem Geheimnis seinen Namen, die App und die Umgebung.
- [x] Given ich sehe ein Geheimnis in der Übersicht, when ich es
      ansehe, then steht dort, wann es zuletzt gesetzt wurde.
- [x] Given ich sehe die Übersicht, when ich sie durchgehe, then steht
      dort KEIN Wert eines Geheimnisses.
- [x] Given ein Geheimnis ist älter als ein Jahr, when ich die
      Übersicht ansehe, then ist das erkennbar.
- [x] Given ein Wert wird von dev und prod geteilt, when ich die
      Übersicht ansehe, then ist das als Befund erkennbar.
- [ ] Given ich sehe die Übersicht auf dem iPhone, when ich sie
      durchgehe, then muss ich nicht seitlich schieben.
- [x] Given ich habe ein Geheimnis gewechselt, when ich die Übersicht
      erneut öffne, then steht dort das neue Datum.

# Constraints

- Die Werte selbst bleiben, wo sie sind — außerhalb des Repos, lesbar
  nur für den Betreiber. Diese Übersicht liest, was es gibt, nicht was
  darin steht.
- Ein Geheimnis zu wechseln bleibt Handarbeit des Betreibers. Die
  Übersicht macht sichtbar, was ansteht.

# Out of Scope

- Ein zentraler Tresor für alle Geheimnisse. Er löst die zwei
  Probleme dieses Requirements nicht (geteilte Werte, unbekanntes
  Alter) und wäre für einen entglittenen Lauf dasselbe Ziel wie heute,
  nur mit mehr Inhalt an einem Ort. Erst wenn Trennung und Alter
  stehen, lohnt die Frage.
- Das Wechseln eines Geheimnisses aus der App heraus.
- Eine Benachrichtigung, wenn ein Geheimnis ein bestimmtes Alter
  erreicht.
- Geheimnisse, die nicht auf diesem Rechner liegen (etwa beim
  Webhoster).

# Herkunft

Analyse `delivery/analyze-feedback/af-001-worker-autonomie.md`,
Befund 6, Kandidat 4.
