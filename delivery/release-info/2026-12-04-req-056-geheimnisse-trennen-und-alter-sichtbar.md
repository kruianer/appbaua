---
repo: AppBaua
package: req-056-geheimnisse-trennen-und-alter-sichtbar
date: 2026-12-04
---
Unter „Zustand“ gibt es jetzt die Ansicht „Geheimnisse“. Sie zeigt alle Passwörter und Zugangsschlüssel auf dem Rechner mit App, Umgebung und dem Datum, an dem sie zuletzt gesetzt wurden, aber nie ihren Inhalt. Rot markiert ist, was älter als ein Jahr ist oder in dev und prod denselben Wert hat. Wechseln musst du ein Geheimnis weiterhin selbst: neuen Wert in die env-Datei eintragen und die Umgebung neu ausrollen, danach steht dort das neue Datum. Bei Geheimnissen, die du noch nie gewechselt hast, steht „spätestens am …“: Sie können älter sein als angezeigt.
