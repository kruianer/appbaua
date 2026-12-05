---
id: bug-047
app: appbaua
priority: high
created: 2026-12-05
---

# Observed

Bricht ein Lauf ab, während Claude eine Datei geschrieben hat, bleibt
diese Änderung in der Arbeitskopie liegen — und danach scheitert
**jeder** Lauf dieses Repos beim Vorbereiten:

```
Repo vorbereiten fehlgeschlagen (Mitdenka): Error: checkout dev failed:
error: Your local changes to the following files would be overwritten
by checkout: tests/plugins-tidy.test.ts
```

Am 05.12. um 16:30 beobachtet: Der Deploy nach prod startete die
Container neu und brach damit den laufenden req-050-Lauf in Mitdenka
ab. Zurück blieb eine halbfertige Testdatei (214 hinzugefügte Zeilen).
Danach scheiterten drei Mitdenka-Läufe innerhalb einer Minute —
Business Requirements, Freigegebene Ideen und Feedback —, alle mit
derselben Meldung.

Von Hand behoben mit `git checkout -- <datei>` in der Arbeitskopie;
danach lief das Repo wieder.

Das Repo ist damit vollständig blockiert, nicht nur für die Aufgabe,
die abgebrochen wurde. Und es fällt schlecht auf: Die Läufe scheitern
in Sekunden, also sieht der Verlauf nach Betrieb aus, nicht nach
Stillstand.

**Dazu kommt ein zweiter Schaden, der schwerer wiegt:** Der Worker
probierte alle fünf Aufgaben Mitdenkas in fünf Sekunden durch
(16:30:43 bis 16:30:47). Danach galt das Repo für diesen Durchgang als
bearbeitet — obwohl nichts geschehen war. Ich habe die Arbeitskopie
danach von Hand freigeräumt, aber der Worker nimmt Mitdenka erst im
nächsten Durchgang wieder vor. Sieben Requirements warten dort in
`ready/`.

Das heißt: Ein blockiertes Repo verbrennt nicht nur seine Aufgaben,
sondern auch seine Runde. Ein Fix, der nur aufräumt, löst das halb —
ein Repo, dessen Hindernis beseitigt wurde, sollte in derselben Runde
noch drankommen.

Vermutlich dieselbe Ursache wie bug-044 (Knipsa, Uftischa und
LivingGardenKeeper standen seit dem 16.11. still, nachdem dort ein Lauf
an einem DNS-Ausfall gescheitert war).

# Expected

Vor dem Vorbereiten eines Repos räumt der Worker auf, was ein früherer
Lauf liegengelassen hat. Eine abgebrochene Arbeit blockiert höchstens
ihren eigenen Lauf, nie die folgenden — und nie andere Aufgaben
desselben Repos.

Was dabei verworfen wird, nennt der Verlauf.

# Steps

0. Sieben Requirements in ein Repo legen, damit sichtbar wird, was
   liegen bleibt
1. Einen langen Lauf in einem Repo starten (etwa ein Requirement, an
   dem Claude Dateien schreibt)
2. Mitten darin den Worker-Container neu starten
3. Zusehen, wie der nächste Lauf dieses Repos am `checkout` scheitert
4. Dasselbe gilt für jede weitere Aufgabe dieses Repos

# Ursache und Fix (2026-12-05)

`syncRepo` holte nach dem `fetch` direkt `checkout -B <branch> origin/<branch>`;
erst danach kamen `reset --hard` und `git clean`. Eine liegengebliebene
Änderung an einer Datei, die auf dem Ziel-Branch anders aussieht, ließ den
Checkout scheitern — bevor aufgeräumt werden konnte. Jeder weitere Lauf des
Repos lief in dieselbe Wand.

Jetzt räumt `syncRepo` eine bestehende Arbeitskopie VOR dem Checkout auf
(`git status` → bei Liegengebliebenem `merge --abort`, `reset --hard`,
`clean -fd`; ignorierte Dateien wie `node_modules`/`.env` bleiben) und gibt
die verworfenen Pfade als `discarded` zurück. Der Verlauf des Laufs nennt sie
("Liegengebliebenes eines abgebrochenen Laufs verworfen: …", ab 10 Dateien
gekürzt). Der Chat (`keepLocalWork`, bug-040) räumt weiterhin nichts weg.

Nachgestellt mit echtem git in `lib/leftover-cleanup.test.ts`.
