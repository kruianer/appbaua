---
id: bug-053
app: appbaua
req: bug-050
priority: high
created: 2026-12-06
---

# Beobachtet

Der Worker-Lauf an bug-052 (06.12., 07:16–08:16) hat den Fix gebaut und
committet — und beim Push verloren. In der Arbeitskopie steht er:

```
fca3f3a  07:25  bug-052: ein erfolgreicher Lauf legt das Paket wirklich nach done/
         lib/execute-step.ts        117 +++++++-
         lib/execute-step.test.ts   150 +++++++++
         lib/release-info.ts         13 ++
         lib/release-info.test.ts    22 +++
```

Auf `dev` kam davon **nichts** an. Angekommen ist nur der Folge-Commit:

```
42ce123  07:27  worker: bug-052-…md abgearbeitet
         delivery/release-info/2026-12-06-bug-052-….md   6 ++++++
```

`git merge-base --is-ancestor fca3f3a 42ce123` sagt **NEIN** — der
Code-Commit ist kein Vorfahr des gepushten Stands. Er wurde also
übersprungen, nicht etwa mitgenommen.

Der Verlauf meldete trotzdem Erfolg, samt grüner Test-Suite:

> … kommt nicht Nacht für Nacht wieder dran. Klappt das Ablegen nicht,
> steht das als Fehler im Verlauf und nicht mehr als Erfolg. …
> — auf dev gepusht (Test-Suite grün: npm test)

„auf dev gepusht" stimmt nur für einen der beiden Commits.

Das Besondere an diesem Fall: Es passierte um 07:25, also **nach** dem
prod-Deploy um 07:16, der bug-050 ausgerollt hat. Der dortige Fix („kein
Ausweichen auf den Default-Branch, keine ungepushten Commits mehr
wegsetzen") deckt diesen Weg des Verlusts demnach nicht ab. Die
Arbeitskopie stand auf `dev`, es gab keinen Neben-Branch und keinen
Reset — der Commit fehlte einfach im Push.

Ironie am Rand: Verloren ging ausgerechnet der Fix für bug-052, der
künftig melden soll, wenn ein Lauf nur scheinbar fertig wird.

# Erwartet

Ein Lauf darf „auf dev gepusht" und „success" nur melden, wenn **alle**
seine Commits auf dem Server sind. Technisch: Nach dem Push muss der
lokale Branch-Stand dem Server-Stand entsprechen; bleibt ein Commit
übrig, ist das ein Fehlschlag mit Nennung des fehlenden Commits — keine
Erfolgsmeldung.

Der bug-052-Fix prüft das für die abgelegte .md („Liegen Claudes
Commits nur lokal, weil ihr Push scheiterte, ist auf dem Server nichts
abgelegt"). Hier fehlte aber **Code**, nicht die .md — die
Erfolgsmeldung hing an der Release-Info, die mitkam. Die Prüfung muss
also am Branch hängen, nicht an einzelnen Dateien.

Wünschenswert zusätzlich: Der Verlauf nennt die Zahl der gepushten
Commits. Dann fällt ein fehlender beim Lesen auf.

# Schritte

1. Lauf, der mehrere Commits macht (Code, dann .md-Ablage).
2. Nach dem Lauf in der Arbeitskopie `git reflog` mit dem Server
   vergleichen.
3. `git merge-base --is-ancestor <code-commit> <gepushter-commit>`

# Hinweis

Der verlorene Fix wurde aus dem Reflog geborgen und ist als `ba8b7dd`
auf dev. Die Arbeitskopien leben in einem Docker-Volume
(`appbaua-prod_worker-work`), das ein späterer Lauf aufräumt — Arbeit,
die dort liegen bleibt, ist nach kurzer Zeit endgültig weg. Bei Ischenka
waren es 59 Entwürfe, die nur knapp noch zu retten waren.

# Umsetzung

Nach jedem gelungenen Push (`commitAndPush` und `pushStages`) fragt der
Worker den Server nach dem Stand des Arbeits-Branches (`git ls-remote`) und
prüft, ob HEAD und der lokale Branch darin enthalten sind
(`missingOnServer` in `lib/workspace.ts`; ist der Server-Stand lokal
unbekannt, gilt `origin/<branch>`). Bleibt ein Commit übrig, ist der Push
gescheitert: der Verlauf nennt Kurz-SHA und Betreff der fehlenden Commits
statt „auf dev gepusht“, und der Lauf endet als Fehler. Gelingt alles,
nennt der Verlauf die Zahl der gepushten Commits, z.B. „auf dev gepusht
(2 Commits)“. Repro mit echtem git: `lib/push-complete.test.ts`.
