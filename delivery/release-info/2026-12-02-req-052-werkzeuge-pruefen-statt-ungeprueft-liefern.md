---
repo: AppBaua
package: req-052-werkzeuge-pruefen-statt-ungeprueft-liefern
date: 2026-12-02
---
If the worker can't run an app's tests because a tool is missing on its machine, it no longer delivers that app's changes untested. It skips that app, and the history shows an error naming the missing tool. The other apps carry on as normal. Once you've installed the tool, the worker picks the app up again by itself; you don't need to reset anything.
