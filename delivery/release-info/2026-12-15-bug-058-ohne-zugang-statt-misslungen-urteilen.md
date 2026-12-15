---
repo: AppBaua
package: bug-058-ohne-zugang-statt-misslungen-urteilen
date: 2026-12-15
---
Liegt eine App fast ganz hinter der Anmeldung und hat der Worker keinen Nachweis-Zugang, wertet er den Nachweis in dev jetzt als „ohne Zugang“ statt als Fehlschlag. Fertig gebaute Anforderungen landen dann bei den erledigten, und im Verlauf steht, was ungeprüft blieb. Das merken Sie am nächsten Nachweis einer solchen App. Anforderungen, die schon als fehlgeschlagen abgelegt sind, müssen Sie selbst wieder zur Bearbeitung freigeben.
