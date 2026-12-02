---
id: req-055
title: Der Worker darf nachsehen, wie es dem laufenden System geht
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
gefunden wurde. Das soll der Worker selbst können.

# Function (What)

Sucht der Worker die Ursache eines Fehlers, kann er nachsehen, wie es
dem laufenden System geht: welche Dienste laufen, was sie zuletzt
gemeldet haben, wie viel Speicher und Rechenzeit sie verbrauchen, und
ob eine App von außen antwortet.

Er sieht nach — er greift nicht ein. Einen Dienst neu starten, eine
Datenbank ändern oder eine Datei schreiben gehört nicht dazu.

Was er dabei erfährt, steht im Verlauf, damit ich nachvollziehen kann,
worauf seine Diagnose beruht.

# Acceptance Criteria

- [ ] Given der Worker untersucht einen Fehler, when er wissen will,
      welche Dienste laufen, then kann er das feststellen.
- [ ] Given ein Dienst verhält sich auffällig, when der Worker seine
      letzten Meldungen braucht, then kann er sie lesen.
- [ ] Given der Worker vermutet einen Speicherengpass, when er
      nachsieht, then erfährt er, wie viel Speicher die Dienste
      verbrauchen.
- [ ] Given der Worker will wissen, ob eine App antwortet, when er
      nachsieht, then erfährt er, ob sie erreichbar ist.
- [ ] Given der Worker hat beim Untersuchen nachgesehen, when ich den
      Verlauf lese, then erkenne ich, was er dabei erfahren hat.
- [ ] Given der Worker untersucht einen Fehler, when er dabei etwas am
      laufenden System ändern wollte, then geht das NICHT.
- [ ] Given der Worker sieht die Konfiguration eines fremden Dienstes
      an, when ich den Verlauf lese, then steht dort KEIN Passwort und
      kein Zugangsschlüssel.

# Constraints

- Der Zugriff auf die laufenden Dienste läuft ausschließlich über den
  bestehenden Überwachungsdienst, der seit req-032 als einziger diesen
  Zugang hat und nur eine feste Liste von Auskünften gibt. Der Worker
  bekommt keinen eigenen Zugang zur Steuerung der Dienste — das war
  die Entscheidung aus bug-005 und bleibt sie.
- Nur lesen. Jede Änderung am laufenden System bleibt ausgeschlossen.

# Out of Scope

- Einen Dienst neu starten, anhalten oder neu bauen.
- Die Datenbank einer App verändern.
- Zugriff auf einen anderen Rechner als den, auf dem der Worker
  selbst läuft.
- Eine eigene Ansicht dafür. Was er erfährt, steht im Verlauf.
- Dass der Worker von sich aus nach Problemen sucht. Er sieht nach,
  wenn er einen Fehler untersucht.

# Herkunft

Analyse `delivery/analyze-feedback/af-001-worker-autonomie.md`,
Befund 1, 3 und 5, Kandidat 2.
