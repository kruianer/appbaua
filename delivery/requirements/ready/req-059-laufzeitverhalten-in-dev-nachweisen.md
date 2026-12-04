---
id: req-059
title: Laufzeitverhalten wird in der laufenden Umgebung nachgewiesen
app: appbaua
area: Worker-Ausführung
priority: normal
created: 2026-12-02
---

# Goal (Why)

22 der 43 bisherigen Fehler stammen aus drei Requirements, deren
Abnahmekriterien beschreiben, wie sich etwas im Betrieb verhält — ein
Chat mit echten Sitzungen, ein Worker, der wirklich läuft. Die Tests
waren grün, der Betrieb nicht. Was nur im Test funktioniert, ist nicht
fertig.

# Function (What)

Beschreiben die Abnahmekriterien eines Requirements, wie sich etwas im
laufenden Betrieb verhält, genügt eine grüne Prüfung nicht. Der Worker
weist zusätzlich in der dev-Umgebung nach, dass es dort tatsächlich so
ist.

Was er dabei feststellt, hält er fest — damit ich vor der Abnahme
sehe, worauf sich „fertig" stützt.

Gelingt der Nachweis nicht, ist das Requirement nicht fertig. Es wird
behandelt wie ein Paket, dessen Prüfung fehlschlägt.

Requirements ohne solches Verhalten bleiben, wie sie sind.

# Acceptance Criteria

- [ ] Given ein Requirement, dessen Kriterien laufendes Verhalten
      beschreiben, when der Worker es abschließt, then hält er einen
      Nachweis aus der dev-Umgebung fest.
- [ ] Given der Worker hat einen solchen Nachweis geführt, when ich
      den Verlauf lese, then erkenne ich, was er in dev festgestellt
      hat.
- [ ] Given der Nachweis in dev gelingt nicht, when der Lauf endet,
      then gilt das Requirement als NICHT fertig.
- [ ] Given ein Requirement beschreibt nur Logik ohne laufendes
      Verhalten, when der Worker es abschließt, then verlangt er
      KEINEN Nachweis aus dev.
- [ ] Given die dev-Umgebung ist nicht erreichbar, when der Worker
      einen Nachweis führen will, then gilt das Requirement als nicht
      fertig und der Verlauf nennt die Unerreichbarkeit als Grund.
- [ ] Given ein Nachweis wurde geführt, when ich ihn lese, then steht
      dort KEIN Zugangsschlüssel und kein Passwort.

# Constraints

- Nachgewiesen wird ausschließlich gegen die dev-Umgebung, nie gegen
  prod — wie bei den Bildern der Doku (req-017).
- Ob ein Requirement laufendes Verhalten beschreibt, entscheidet der
  Worker an dessen Abnahmekriterien. Es gibt keine Kennzeichnung, die
  ich pflegen muss.

# Out of Scope

- Verhalten, das sich nur unter echter Last zeigt (Rate-Limit,
  Speichermangel). Dafür reicht ein Nachweis in dev nicht, und es
  gehört getrennt entschieden.
- Dasselbe für Bugs. Dieses Requirement betrifft Requirements.
- Ein Nachweis gegen prod.
- Eine Ansicht, die alle Nachweise sammelt. Sie stehen im Verlauf.
- Das automatische Wiederholen eines misslungenen Nachweises — das
  folgt den Regeln aus req-053.

# Herkunft

Analyse `delivery/analyze-feedback/af-002-wo-die-arbeit-versickert.md`,
Befund 2, Kandidat 2.
