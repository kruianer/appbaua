---
id: req-061
title: Der Worker bearbeitet mehrere Repos gleichzeitig
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-04
---

# Goal (Why)

Heute geht der Worker die Repos streng hintereinander durch. Arbeite
ich an mehreren Repos, wartet das zweite, bis das erste fertig ist —
obwohl zwischen ihnen keine Abhängigkeit besteht. Bei einem Lauf von
bis zu zwei Stunden heißt das: ich sehe das Ergebnis am zweiten Repo
erst Stunden später, ohne Grund.

# Function (What)

Hat mehr als ein Repo etwas zu tun, arbeitet der Worker mehrere
gleichzeitig ab — je Repo ein eigener Lauf.

Wie viele gleichzeitig laufen dürfen, lege ich in der App fest. Mehr
Läufe als Repos mit Arbeit entstehen nie: ein Lauf wird nur begonnen,
wenn es für dieses Repo etwas zu tun gibt.

Welche Repos zuerst drankommen, entscheidet weiterhin ihre
Reihenfolge. Wird ein Platz frei, rückt das nächste Repo nach.

Je Repo läuft höchstens einer. Zwei Läufe im selben Repo würden sich
dieselbe Arbeitskopie teilen.

Die Aktivitätsanzeige zeigt alle gerade laufenden untereinander, nicht
nur einen.

Das Wochenbudget je Repo gilt unverändert weiter.

# Acceptance Criteria

- [x] Given drei Repos haben offene Arbeit und die Obergrenze steht auf
      3, when der Worker einen Durchgang beginnt, then arbeitet er an
      allen drei gleichzeitig.
- [x] Given der Worker arbeitet an drei Repos gleichzeitig, when ich
      die Aktivitätsanzeige öffne, then sehe ich alle drei untereinander
      mit Repo und Aufgabe.
- [x] Given fünf Repos haben offene Arbeit und die Obergrenze steht auf
      3, when der Worker einen Durchgang beginnt, then laufen genau 3.
- [x] Given fünf Repos haben offene Arbeit, die Obergrenze steht auf 3
      und einer der drei Läufe ist fertig, when ich kurz danach
      nachsehe, then arbeitet der Worker am vierten Repo.
- [x] Given die Repos haben die Reihenfolge A, B, C, D und die
      Obergrenze steht auf 2, when der Worker einen Durchgang beginnt,
      then laufen A und B, NICHT C oder D.
- [x] Given nur ein Repo hat offene Arbeit, when der Worker einen
      Durchgang beginnt, then läuft genau einer.
- [x] Given kein Repo hat offene Arbeit, when der Worker einen
      Durchgang beginnt, then läuft KEIN Lauf.
- [x] Given ein Repo hat drei offene Requirements, when der Worker es
      bearbeitet, then läuft für dieses Repo genau EIN Lauf, nicht drei.
- [x] Given ich setze die Obergrenze von 3 auf 1, when der Worker den
      nächsten Durchgang beginnt, then läuft genau einer.
- [ ] Given einer von drei gleichzeitigen Läufen trifft das
      Rate-Limit, when ich die App ansehe, then pausiert der Worker
      insgesamt und KEIN weiterer Lauf wird begonnen.
- [ ] Given einer von drei gleichzeitigen Läufen schlägt mit einem
      Fehler fehl, when die anderen zwei weiterarbeiten, then werden
      sie NICHT abgebrochen.
- [ ] Given drei Läufe haben sich zeitlich überlappt, when ich den
      Verlauf lese, then erkenne ich, welche gleichzeitig liefen.
- [ ] Given das Wochenbudget eines Repos ist aufgebraucht, when der
      Worker einen Durchgang beginnt, then wird für dieses Repo KEIN
      Lauf begonnen und die anderen Repos laufen unverändert weiter.
- [ ] Given ich schalte den Worker aus, während drei Läufe laufen,
      when ich danach nachsehe, then wird KEIN neuer Lauf begonnen.
- [ ] Given ich arbeite im Chat an einem Repo, when der Worker dasselbe
      Repo bearbeitet, then landet KEINE Änderung des Chats in der
      Arbeitskopie des Workers und umgekehrt.

# Constraints

- Je Repo höchstens ein gleichzeitiger Lauf. Zwei Läufe im selben Repo
  teilten sich Arbeitskopie und Branch und kollidierten beim Pushen.
- Das Rate-Limit gehört meinem Konto, nicht einem Repo. Trifft ein Lauf
  es, pausiert der Worker als Ganzes — ein weiterlaufender Lauf träfe
  dasselbe Limit und schriebe nur Fehlschläge in den Verlauf. Dasselbe
  gilt für eine abgelaufene Anmeldung.
- Die Reihenfolge der Repos bleibt maßgeblich dafür, wer einen freien
  Platz bekommt (Vision: "Der Worker geht die Repos in ihrer
  Prio-Reihenfolge durch").
- Das Wochenbudget je Repo (req-044) bleibt unverändert und wird nicht
  umgerechnet.
- Chat und Worker behalten ihre getrennten Arbeitskopien (req-040).

# Out of Scope

- Eine Tab-Anzeige zum Wischen zwischen den laufenden Repos. Im ersten
  Schritt stehen sie untereinander; die Ansicht ist req-062.
- Mehrere gleichzeitige Läufe im selben Repo.
- Ein Gesamtbudget über alle Repos hinweg, zusätzlich zu den
  Repo-Budgets.
- Das Repo aussetzen, solange ich dort im Chat arbeite.
- Die Obergrenze automatisch an die Auslastung des Rechners anpassen.
- Die Parallelität nach einem Rate-Limit vorübergehend senken.
- Läufe auf einen anderen Rechner verteilen.

# Herkunft

Eigener Wunsch des Betreibers (04.12.2026).
