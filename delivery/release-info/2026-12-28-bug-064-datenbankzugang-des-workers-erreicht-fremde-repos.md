---
repo: AppBaua
package: bug-064-datenbankzugang-des-workers-erreicht-fremde-repos
date: 2026-12-28
---
Wenn der Worker oder der Chat an einer deiner Apps arbeitet, kommt diese Arbeit nicht mehr von selbst an die Datenbank von appbaua. Fremde Tabellen wie die von Mitdenka können dort auf diesem Weg nicht mehr entstehen. Eine eigene Anzeige dafür gibt es nicht; du merkst es daran, dass nach künftigen Läufen keine neuen fremden Tabellen in der appbaua-Datenbank auftauchen. Der Schutz gilt in prod erst, wenn du diesen Stand dorthin freigibst. Die schon vorhandenen Mitdenka-Tabellen sind noch da, die löschst du nach einem Backup selbst.
