---
repo: AppBaua
package: bug-056-skip-ci-im-letzten-commit-verhindert-dev-deploy
date: 2026-12-13
---
Wenn der Worker ein Requirement fertig hat, kommt der neue Stand jetzt wieder von selbst auf dev, auch bei Schritten aus einem Handbuch-Kapitel. Du musst den dev-Deploy nicht mehr von Hand anstoßen. Du merkst es daran, dass nach jedem fertigen Schritt die Änderung direkt auf dev zu sehen ist und der Verlauf „Deploy über den Push“ statt „kein Deploy“ nennt.
