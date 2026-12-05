---
repo: AppBaua
package: req-053-reparieren-solange-es-vorangeht
date: 2026-12-02
---
Scheitert ein Paket an den Tests, bessert der Worker jetzt mehrmals nach, statt nur einmal – solange dabei weniger Tests fehlschlagen, höchstens aber fünfmal. Kommt er nicht weiter, legt er das Paket wie bisher bei den gescheiterten ab, und im Verlauf steht, ob er mangels Fortschritt oder wegen der Obergrenze aufgehört hat. Du merkst es daran, dass weniger Pakete liegen bleiben, und an diesem Grund im Verlauf; die zusätzlichen Versuche zählen nicht gegen dein Wochenbudget.
