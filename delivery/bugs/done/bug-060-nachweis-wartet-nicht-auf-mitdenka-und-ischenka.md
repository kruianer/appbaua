---
id: bug-060
app: appbaua
req: req-059
priority: high
created: 2026-12-20
---

# Beobachtet

Am 20.12.2026 gingen sieben Requirements von Mitdenka (req-082, 083, 085
bis 089) nach `failed/`: Der Nachweis lief jedes Mal gegen den Stand davor.
In der Nacht zum 19.12. scheiterten zwei Seiten von Ischenka, weil dev den
neuen Stand erst nach über 15 Minuten auslieferte.

# Erwartet

Der Worker wartet mit dem Nachweis, bis dev seinen Stand ausliefert, auch
wenn die App ihn woanders meldet oder der Deploy länger dauert.

# Ursache

- Mitdenka verlangt für `/api/version` eine Anmeldung (401) und meldet den
  Commit offen unter `/api/health`. Der Worker fragte nur `/api/version`,
  nahm "meldet keinen Stand" an und wartete gar nicht.
- Die Wartezeit war 15 Minuten; Ischenkas Deploy braucht 13 bis 36.

# Behebung

`awaitDevCommit` fragt nach `/api/version` auch `/api/health` und wartet bis
zu 45 Minuten. Tests in lib/dev-proof.test.ts. Der Beleg am echten Lauf
steht aus (bug-054: in dev läuft kein Worker).
