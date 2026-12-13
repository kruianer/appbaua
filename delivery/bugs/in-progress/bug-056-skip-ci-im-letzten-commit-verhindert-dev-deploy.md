---
id: bug-056
app: appbaua
priority: normal
created: 2026-12-13
---

# Observed

Wenn der Worker ein Requirement abarbeitet, pusht er seine Commits
gesammelt, und der letzte Commit („worker: req-NNN-… abgearbeitet“)
trägt `[skip ci]`. GitHub wertet `[skip ci]` im Kopf-Commit für den
ganzen Push aus, deshalb läuft für den gesamten Code des Requirements
kein Deploy auf dev.

Gefunden in ischenka: req-017 (Stammlisten-Eintrag anlegen) war fertig
und auf main (Code-Commits ada328b8 … 1dad571a, danach 5463df35 mit
`[skip ci]`), aber auf dev lief noch der Stand vor req-017. Der Betreiber
sah auf dev nur die Listen, nicht das Anlegen. Der dev-Deploy musste von
Hand per `workflow_dispatch` angestoßen werden.

# Expected

Nach jedem abgearbeiteten Requirement läuft der dev-Deploy über den
neuen Code. `[skip ci]` darf nur einen Push treffen, der ausschließlich
Verwaltungsdateien enthält (etwa das Verschieben der Requirement-Datei),
nie einen Push, der auch Code-Commits mitnimmt. Zum Beispiel: Code-Commits
zuerst ohne `[skip ci]` pushen, den Abschluss-Commit getrennt danach, oder
`[skip ci]` beim gemeinsamen Push weglassen.

# Steps (optional)

1. Ein Requirement in einem Repo mit dev-Deploy auf Push (z. B. ischenka,
   `.github/workflows/deploy-dev.yml`) vom Worker abarbeiten lassen.
2. `gh run list --workflow deploy-dev.yml` zeigt für den Push keinen Lauf.

Hinweis: Im Code gibt es `lib/push-skip-ci.test.ts`; dort liegt
vermutlich die Stelle.
