---
repo: AppBaua
package: bug-045-worker-kann-die-oberflaeche-in-dev-nicht-pruefen
date: 2026-12-05
---
Der Worker bleibt beim Nachweis in dev nicht mehr an der Anmeldeseite hängen: Er sieht sich die Seiten hinter der Anmeldung an und prüft vorher, ob dev schon seinen neuen Stand zeigt. Kommt er doch einmal nicht hinein, landet das Requirement nicht mehr unter den fehlgeschlagenen; im Verlauf steht dann, was er nicht prüfen konnte. Damit er hineinkommt, musst du einmal einen Schlüssel erzeugen und ihn wie in der DevOps-Anleitung im Abschnitt „Nachweis-Zugang“ beschrieben in die Einstellungen von dev und prod eintragen, danach beide Umgebungen neu ausrollen.
