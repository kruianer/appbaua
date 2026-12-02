---
repo: AppBaua
package: bug-043-pnpm-fehlt-im-worker-container
date: 2026-12-02
---
Der Worker kann Mitdenka und Knipsa jetzt wieder richtig prüfen, statt sie ungeprüft auszuliefern oder ab der nächsten Änderung ganz zu überspringen. Sie merken es daran, dass bei diesen beiden Repos im Verlauf der Vermerk „Tests nicht ausführbar — ungeprüft“ wegfällt. Das wirkt, sobald der Worker neu gebaut und gestartet ist.
