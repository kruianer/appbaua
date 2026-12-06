---
repo: AppBaua
package: bug-054-worker-requirements-sind-in-dev-nicht-nachweisbar
date: 2026-12-06
---
Requirements, die nur das Verhalten des Workers betreffen, landen nach erledigter Arbeit nicht mehr in „fehlgeschlagen“, nur weil sich das in der Testumgebung nicht zeigen lässt. Sie werden als fertig abgelegt, und im Verlauf steht dazu „nachzuweisen am nächsten echten Lauf“. Bei der Abnahme solcher Requirements lohnt deshalb ein Blick auf den nächsten Worker-Lauf, ob er sich wie beschrieben verhält.
