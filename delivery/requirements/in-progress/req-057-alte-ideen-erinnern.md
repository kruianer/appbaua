---
id: req-057
title: Der Worker erinnert an liegengebliebene Ideen
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-02
---

# Goal (Why)

Über alle Repos liegen 58 Ideen, und in keinem einzigen wurde je eine
umgesetzt. Eine davon hat im September ein Problem beschrieben, das im
November teuer wurde — sie lag zehn Wochen, ohne dass jemand sie wieder
zu Gesicht bekam. Eine neue Idee erscheint einmal im Verlauf und
verschwindet dann in der Historie.

# Function (What)

Schlägt der Worker eine neue Idee für ein Repo vor, nennt er im selben
Verlaufseintrag die offenen Ideen dieses Repos, die älter als 30 Tage
sind: die drei ältesten mit Namen und Alter, dazu die Gesamtzahl der
fälligen.

Wurde eine Idee genannt, wird sie für 30 Tage nicht erneut genannt.
Danach kommt sie wieder, solange sie offen bleibt.

Der Worker verwirft nichts und verschiebt nichts. Er erinnert; die
Entscheidung trifft der Betreiber im Repo.

# Acceptance Criteria

- [x] Given in einem Repo liegen offene Ideen, die älter als 30 Tage
      sind, when der Worker dort eine neue Idee vorschlägt, then nennt
      der Verlaufseintrag die drei ältesten mit Namen.
- [x] Given der Verlaufseintrag nennt alte Ideen, when ich ihn lese,
      then steht bei jeder, wie alt sie ist.
- [x] Given in einem Repo sind 12 Ideen älter als 30 Tage, when der
      Worker erinnert, then nennt er drei mit Namen und die Zahl 12.
- [ ] Given eine Idee wurde heute im Verlauf genannt, when der Worker
      morgen erneut eine Idee vorschlägt, then wird sie NICHT erneut
      genannt.
- [ ] Given eine Idee wurde vor 31 Tagen genannt und ist noch offen,
      when der Worker eine Idee vorschlägt, then wird sie wieder
      genannt.
- [x] Given alle offenen Ideen eines Repos sind jünger als 30 Tage,
      when der Worker dort eine neue vorschlägt, then enthält der
      Verlaufseintrag KEINE Erinnerung.
- [ ] Given der Worker hat an alte Ideen erinnert, when ich ins Repo
      sehe, then wurde dort KEINE Idee verschoben, geändert oder
      gelöscht.

# Constraints

- Das Alter einer Idee ergibt sich aus dem Datum in der Idee selbst,
  nicht aus dem Dateidatum — beim Klonen entstehen neue Dateidaten.
- Die Erinnerung gehört in den Verlaufseintrag des Ideen-Laufs, nicht
  in einen eigenen Lauf. Sie kostet damit keinen zusätzlichen
  Durchgang.

# Out of Scope

- Eine Ansicht für Ideen in appbaua. Der Betreiber sieht sie
  weiterhin im Repo; nur die Erinnerung ist neu.
- Das automatische Verwerfen alter Ideen. Die 58 bestehenden werden
  von Hand durchgegangen; der Worker löscht nichts.
- Aus einer Idee ein Requirement machen — das ist req-058.
- Eine Benachrichtigung außerhalb der App.
- Eine Erinnerung an liegengebliebene Bugs oder Requirements. Die
  liegen in `ready/` und erscheinen in der Vorschau der nächsten
  Aktivitäten.

# Herkunft

Analyse `delivery/analyze-feedback/af-002-wo-die-arbeit-versickert.md`,
Befund 1, Kandidat 1.
