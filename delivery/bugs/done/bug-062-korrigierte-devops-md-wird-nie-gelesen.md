# bug-062: Eine auf dem Server korrigierte devops.md wird nie gelesen

## Beobachtung

Das neue Repo Betriebskostenabrechnung hat vier Requirements in `ready/`, aber
der Worker nimmt keines und die Warteliste zeigt das Repo nicht. Im Verlauf
steht nur ein Fehler von 15:53: „Kein Arbeits-Branch … Branch `dev` gibt es
auf dem Server nicht, und delivery/devops.md nennt keinen Arbeits-Branch". Um
16:35 wurde `main` in der devops.md als Arbeits-Branch eingetragen — danach
änderte sich nichts mehr.

## Ursache

`prepareRepoOnConvention` holt den Stand vom Server (fetch), liest die
devops.md dann aber aus der Arbeitskopie. Die steht dort, wo der letzte Lauf
sie hinterlassen hat — bei Betriebskosten auf dem ersten Commit, ohne
Branch-Angabe. Weil der Arbeits-Branch daraus nicht hervorgeht, bricht das
Vorbereiten ab, bevor die Arbeitskopie auf den neuen Stand gesetzt wird. So
bleibt die alte devops.md für immer liegen. Die Warteliste schluckt den Fehler
und zeigt das Repo als „nichts zu tun".

## Behebung

Die devops.md wird aus dem Upstream des ausgecheckten Branches gelesen, also
aus dem frisch geholten Stand des Servers. Nur ohne Upstream — oder im Chat des
Betreibers, dessen lokale Änderungen zählen — aus der Arbeitskopie.

## Abnahmekriterien

- [x] Steht die Arbeitskopie noch auf einer devops.md ohne Arbeits-Branch und
      nennt die devops.md auf dem Server `main`, arbeitet der Worker auf `main`.
- [x] Ohne Upstream gilt wie bisher die devops.md der Arbeitskopie.
