---
id: bug-059
app: appbaua
req: req-059
priority: high
created: 2026-12-18
---

# Beobachtet

Bei LivingGardenTwin endete fast jeder Nachweis in dev mit „misslungen“,
weil dev noch den alten Stand auslieferte. Im Verlauf stand dabei
„Stand in dev nicht bestätigt — dev meldet unter /api/version keinen
Stand“, obwohl `/api/version` dort antwortet: `{"version":"07b3e9a"}`.
In den 14 Tagen bis 18.12.2026 gingen so rund 25 Requirements von
LivingGardenTwin nach `failed/`.

# Erwartet

Der Worker erkennt den Stand auch unter `version` (und `sha`), wartet auf
seinen Deploy und weist erst dann nach.

# Ursache

`awaitDevCommit` (lib/dev-proof.ts) las nur das Feld `commit`. Jede andere
Antwort galt als „meldet keinen Stand“: der Worker wartete nicht, und der
Nachweis lief gegen den alten Stand.

# Behebung

`reportedCommit` liest `commit`, daneben `version` und `sha`, dort aber nur
eine Commit-Kennung (7–40 Hex-Zeichen): eine Versionsnummer wie „1.4.2“
ist kein Stand, auf den sich warten ließe. Tests in lib/dev-proof.test.ts.
