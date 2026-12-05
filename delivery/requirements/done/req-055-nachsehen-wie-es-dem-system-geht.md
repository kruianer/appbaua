---
id: req-055
title: Claude darf nachsehen, wie es dem laufenden System geht
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-02
---

# Goal (Why)

Bei sieben Fehlern der letzten Monate lag die Ursache nicht im Code,
sondern im laufenden System — ein Dienst ohne Werkzeug, ein voller
Speicher, eine Datei am falschen Ort. Jedes Mal musste ich die Befehle
selbst eingeben und das Ergebnis zurückmelden, damit die Ursache
gefunden wurde. Das soll Claude selbst können — nachts im Worker
genauso wie tagsüber, wenn ich im Chat mit ihm arbeite.

# Function (What)

Sucht Claude die Ursache eines Fehlers, kann es nachsehen, wie es dem
laufenden System geht: welche Dienste laufen, was sie zuletzt gemeldet
haben, wie viel Speicher und Rechenzeit sie verbrauchen, ob eine App
von außen antwortet, und was in den Datenbanken steht.

Das gilt für beide Wege, auf denen Claude in appbaua arbeitet: für den
nächtlichen Worker und für den Chat. Heute kann es keiner von beiden —
dem Chat fehlt sogar mehr als dem Worker.

Es sieht nach — es greift nicht ein. Einen Dienst neu starten, eine
Datenbank ändern oder eine Datei außerhalb der eigenen Arbeitskopie
schreiben gehört nicht dazu.

Was dabei herauskommt, ist nachlesbar: im Verlauf, wenn der Worker
nachgesehen hat, und im Gespräch, wenn es der Chat war.

# Acceptance Criteria

- [x] Given der Worker untersucht einen Fehler, when er wissen will,
      welche Dienste laufen, then kann er das feststellen.
- [x] Given ich frage im Chat, welche Dienste gerade laufen, when
      Claude antwortet, then nennt es sie.
- [x] Given ein Dienst verhält sich auffällig, when Claude seine
      letzten Meldungen braucht, then kann es sie lesen.
- [x] Given ich frage im Chat nach dem Inhalt einer Tabelle einer
      überwachten App, when Claude antwortet, then nennt es ihn.
- [x] Given Claude vermutet einen Speicherengpass, when es nachsieht,
      then erfährt es, wie viel Speicher die Dienste verbrauchen.
- [x] Given Claude will wissen, ob eine App antwortet, when es
      nachsieht, then erfährt es, ob sie erreichbar ist.
- [x] Given der Worker hat beim Untersuchen nachgesehen, when ich den
      Verlauf lese, then erkenne ich, was er dabei erfahren hat.
- [x] Given Claude untersucht einen Fehler, when es dabei etwas am
      laufenden System ändern wollte, then geht das NICHT.
- [x] Given Claude sieht die Konfiguration eines fremden Dienstes an,
      when ich das Ergebnis lese, then steht dort KEIN Passwort und
      kein Zugangsschlüssel.

# Constraints

- Der Zugriff auf die laufenden Dienste läuft ausschließlich über den
  bestehenden Überwachungsdienst, der seit req-032 als einziger diesen
  Zugang hat und nur eine feste Liste von Auskünften gibt. Weder
  Worker noch Chat bekommen einen eigenen Zugang zur Steuerung der
  Dienste — das war die Entscheidung aus bug-005 und bleibt sie.
- Nur lesen. Jede Änderung am laufenden System bleibt ausgeschlossen.
- Der Zugriff auf Datenbanken ist lesend. Eine Abfrage, die Daten
  ändert, wird nicht ausgeführt.

# Out of Scope

- Einen Dienst neu starten, anhalten oder neu bauen.
- Daten in einer Datenbank verändern.
- Zugriff auf einen anderen Rechner als den, auf dem appbaua selbst
  läuft.
- Eine eigene Ansicht dafür. Was Claude erfährt, steht im Verlauf oder
  im Gespräch.
- Dass Claude von sich aus nach Problemen sucht. Es sieht nach, wenn
  es einen Fehler untersucht oder gefragt wird.
- Die übrigen Mängel des Chats: dass seine Nachrichten ohne
  Gesprächsauftrag weitergereicht werden und dass Rückfragen nicht
  möglich sind (af-003, Kandidat 1 und 2).

# Herkunft

Analysen `delivery/analyze-feedback/af-001-worker-autonomie.md`
(Befund 1, 3 und 5, Kandidat 2) und
`delivery/analyze-feedback/af-003-chat-kann-wenig.md`
(Befund 4, Kandidat 3).
