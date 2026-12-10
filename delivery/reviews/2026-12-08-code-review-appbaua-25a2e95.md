---
type: code-review
repo: AppBaua
commit: 25a2e95
date: 2026-12-08
---

# Code-Review: AppBaua (25a2e95)

Automatisch erstellt vom appbaua-Worker am 2026-12-08.

Die Prüfung war schon fertig, als diese Erinnerung kam. Der vollständige Bericht steht in meiner vorigen Antwort. Ich habe nichts geändert, committet oder gepusht.

- **Quality Gate:** Alle 2314 Tests laufen grün (9 übersprungen), der Typecheck ist ohne Fehler. Lint zeigt die bekannten 5 Warnungen, `npm audit` weiter 1 critical und 4 high.
- **Neue schwere Befunde:**
  - Jeder mit einem erfundenen Session-Cookie kann über die neue Schnittstelle zum Anhalten fremde prod-Umgebungen stoppen.
  - Das Anhalten bricht mitten in einer Umgebung ab, wenn ein Container schon gestoppt ist oder länger als 5 Sekunden zum Beenden braucht. Beides ist auf dem Rechner zu sehen.
  - Bei req-068 sind zwei Abnahmekriterien abgehakt, aber nicht gebaut: Bei angehaltener Umgebung landet das Paket in `failed/`, und die Anzeige des frei gewordenen Speichers fehlt.
  - Der Schutz für lesende SQL-Abfragen lässt sich mit Anführungszeichen oder einem Kommentar um den Funktionsnamen umgehen.
  - Ein Lauf, der in den Timeout läuft, kann als Rate-Limit gelten. Dann scheitert das Paket nie, und der ganze Worker pausiert jedes Mal eine Stunde.
- **Alte Befunde:** Die Befunde 1 bis 4 aus dem letzten Bericht bestehen unverändert. Keiner der Befunde liegt als Bug in `delivery/bugs/ready/`.

**Aus `systemblick`:**
- `wellarita-dev`, `wegfara-dev` und `knipsa-dev` sind seit etwa 6 Stunden gestoppt.
- `knipsa-dev-sicherung-1` steht auf Exited (137), wurde also nach Ablauf der Wartezeit hart beendet.
- `uftischa-dev-migrate-1` und `uftischa-prod-migrate-1` sind ganz normal beendete Einmal-Container.
- `lgt-prod-monitoring-watchdog` war gerade erst eine Sekunde oben, vielleicht startet er immer wieder neu. Das gehört nicht zu diesem Repo.
