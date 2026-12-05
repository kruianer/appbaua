---
id: af-003
app: appbaua
created: 2026-12-02
---

# Der Eindruck

> Wir haben in appbaua den Chat eingebaut, ebenfalls eine
> Claude-Code-CLI, um für Bugs und Requirements nicht auf VS Code
> angewiesen zu sein. Der Chat kann aber extrem wenig. Wenn es
> beispielsweise ums Analysieren geht für das Schreiben eines Bugs
> oder Requirements — er kann eigentlich nur eine Anweisung an den
> Worker geben. Meine Hoffnung war, dass er gleich mächtig ist wie der
> Claude-Code-Chat in VS Code. Lässt sich das machen?
>
> Denke, dass aber beispielsweise der Chat nicht auf den Beelink
> zugreifen kann, obwohl er darauf läuft, die Datenbanken nicht checken
> kann etc. Also Ähnliches wie beim Worker.

# Was ich gefunden habe

## 1. Es ist dieselbe CLI, aber nicht derselbe Modus

Der Chat ruft Claude so auf (`lib/claude-runner.ts`):

```
claude -p <prompt> --model <modell> --dangerously-skip-permissions
       --output-format stream-json --verbose
       [--resume <sitzung> | --session-id <neu>]
```

**`-p` ist `--print`** — der nicht-interaktive Modus. Claude bekommt
einen Auftrag, arbeitet ihn ab, antwortet, der Prozess endet. Das ist
derselbe Aufruf, mit dem der nächtliche Worker ein Requirement
umsetzt.

In VS Code läuft dieselbe CLI im **interaktiven** Modus: Claude darf
zwischendurch nachfragen, du siehst jeden Schritt, du kannst
dazwischengehen, und die Sitzung bleibt offen.

Das ist der Unterschied — nicht das Modell, nicht die Werkzeuge.

## 2. Der Chat gibt deine Nachricht roh weiter

`lib/chat-session-manager.ts`, Zeile 198:

```
outcome = await runClaudeImpl(dir, content, { model, signal, onEvent, resume })
```

`content` ist deine Nachricht, unverändert. Es gibt **keinen Prompt
drumherum** — keinen Hinweis, dass dies ein Gespräch ist, dass du
danebensitzt und antworten kannst, welche Skills verfügbar sind oder
was der Chat überhaupt leisten soll.

Zum Vergleich: Der Worker bekommt für jede Aufgabe einen
ausgearbeiteten Auftrag — `securityPrompt` etwa ist 25 Zeilen lang und
sagt genau, was zu prüfen und wie zu berichten ist. Der Chat bekommt
nichts.

Daraus folgt, was du beobachtest: Claude liest deine Nachricht als
Arbeitsauftrag, nicht als Gesprächsbeitrag. Es arbeitet ihn ab und
schweigt. Es fragt nicht nach, weil ihm niemand gesagt hat, dass es
darf.

## 3. Die Skills sind da — aber niemand sagt es

In der Arbeitskopie des Chats liegen alle Skills:

```
/chat-work/github-com-kruianer-appbaua/.claude/skills/
  capture-bug  capture-requirement  analyze-feedback  setup-*  (11 Stück)
```

Die CLI kennt sie auch: `claude --help` sagt ausdrücklich *"Skills
still resolve via /skill-name"*. Sie wären also benutzbar — nur steht
nirgends, dass es sie gibt. In VS Code siehst du sie in einer Liste;
im Chat musst du ihren Namen kennen und tippen.

## 4. Der Chat ist schlechter ausgestattet als der Worker

Der Betreiber vermutete es, und es trifft zu — stärker als erwartet.
Gemessen am 02.12. in beiden prod-Containern:

| Werkzeug | Chat | Worker |
|---|---|---|
| `psql` (Datenbank) | **fehlt** | fehlt |
| `docker` (Container) | **fehlt** | fehlt |
| `curl` (eine App abrufen) | **fehlt** | fehlt |
| `jq`, `rg` | **fehlt** | fehlt |
| `python3` | **fehlt** | vorhanden |
| `ssh` | **fehlt** | vorhanden |
| `perl`, `make`, `gcc` | **fehlt** | vorhanden |

Der Chat hat also **alles, was dem Worker fehlt — und zusätzlich fünf
Dinge, die der Worker hat.** Ihm bleiben `bash`, `git`, `node`, `npm`,
`free` und `df`.

Die Zugänge zeigen dasselbe halbe Bild wie in af-001:

```
PGHOST:        gesetzt     (aber kein psql, um ihn zu nutzen)
GITHUB_TOKEN:  gesetzt
Docker-Socket: fehlt
Host-/proc:    vorhanden   (für die System-Kacheln, req-009)
```

**Das ist derselbe Befund wie af-001, Befund 1 und 3** — nur für den
Chat-Container, und dort schärfer. Der dort vorgeschlagene Kandidat
(heute req-055, „Der Worker darf auf das System sehen") ist für den
Chat genauso nötig, spricht aber ausschließlich vom Worker. Der Chat
ist dort nicht mitgedacht.

## 5. Dreizehn Bugs, und keiner betraf die Fähigkeiten

Alle Chat-Bugs seit Einführung:

```
bug-028 CLI nicht gefunden        bug-037 Token nicht erneuerbar
bug-029 Sitzung verloren          bug-038 Sitzung stirbt beim Tabwechsel
bug-030 Eingabe und Abbrechen     bug-039 Antwort erst später sichtbar
bug-032 Sitzung nicht speicherbar bug-040 Arbeitskopie verliert Commits
bug-033 Breite, Rollbalken        bug-041 kann nicht pushen
bug-034 scrollt nicht mit         bug-042 Verlauf scrollt seitlich
bug-035 keine Shell
```

**Dreizehn Bugs, und alle dreizehn betreffen die Umgebung** —
Container, Sitzung, Darstellung, Rechte. **Keiner einzige** betrifft
das, was Claude im Chat tun darf oder wie es dort angesprochen wird.

Die ganze bisherige Arbeit ging in den Körper. Der Auftrag an den Kopf
ist seit req-040 unverändert: ein leerer Prompt.

# Das Muster

**Der Chat wurde als Fernbedienung für den Worker gebaut, nicht als
Gesprächspartner — und benutzt deshalb denselben nicht-interaktiven
Aufruf.** Claude bekommt dort einen Auftrag statt eines Gesprächs,
ohne Hinweis darauf, dass jemand danebensitzt, nachfragen kann und
Skills zur Verfügung stehen.

Deine Beobachtung „er kann eigentlich nur eine Anweisung an den Worker
geben" trifft es genau: Er ist gebaut, um Anweisungen entgegenzunehmen,
nicht um mitzudenken.

**Dazu kommt derselbe Körper-Befund wie in af-001, nur schärfer.** Der
Chat-Container ist noch dünner ausgestattet als der des Workers
(Befund 4). Beides zusammen erklärt den Eindruck vollständig: Claude
bekommt dort keinen Gesprächsauftrag **und** keine Werkzeuge, mit
denen sich etwas untersuchen ließe.

# Was dagegen spricht

**Der `--print`-Modus ist nicht die ganze Erklärung.** Claude kann auch
darin mehrere Schritte machen, Dateien lesen, suchen und Skills
aufrufen. Was wirklich fehlt, ist die Rückfrage-Möglichkeit — und die
hat zwei Gründe, von denen nur einer der Modus ist: Der zweite ist,
dass die Oberfläche keine Zwischenfrage darstellen könnte. Eine
Rückfrage bräuchte einen Weg zurück in den laufenden Prozess, und den
gibt es im Chat heute nicht.

**„Gleich mächtig wie VS Code" ist nicht vollständig erreichbar.** In
VS Code siehst du jede Werkzeug-Nutzung, kannst sie ablehnen, und
Claude kann dich mitten in der Arbeit fragen. Der Chat läuft mit
`--dangerously-skip-permissions` — er fragt nie, weil er nicht fragen
kann. Das ließe sich ändern, aber es wäre ein anderer Bau, nicht eine
Einstellung.

**Ein Teil des Eindrucks könnte Gewöhnung sein.** In VS Code hast du
Monate an Übung; im Chat tippst du dieselbe Frage und bekommst eine
knappere Antwort. Dass der Chat „extrem wenig kann", könnte zum Teil
heißen: Er verhält sich anders als erwartet, nicht unbedingt
schlechter. Ich kann das nicht messen — es steht hier, weil es die
Einschätzung beeinflusst.

**Gegen meinen Befund 3:** Dass die Skills erreichbar wären, habe ich
nicht ausprobiert, nur aus `--help` und dem Dateibestand geschlossen.
Ob `/capture-requirement` im Chat tatsächlich läuft, ist ungeprüft —
und solange bug-035 (fehlende Shell) nicht auf prod ist, würde es
vermutlich mittendrin scheitern.

# Kandidaten

## 1. Der Chat sagt Claude, dass es ein Gespräch ist

- **Ändert:** Jede Chat-Nachricht bekommt einen Rahmen, der heute
  fehlt: dass ein Mensch danebensitzt und antwortet, dass Nachfragen
  erlaubt und erwünscht sind, welche Skills im Repo liegen, und wofür
  der Chat da ist (Bugs und Requirements erfassen, Code ansehen,
  etwas prüfen).
- **Adressiert:** Befund 2 (roher Weitergabe-Aufruf) und Befund 3
  (unsichtbare Skills) — also den Großteil des Eindrucks, ohne dass
  am Aufbau etwas geändert wird.
- **Löst nicht:** Echte Rückfragen mitten in der Arbeit. Claude würde
  am Ende fragen, nicht zwischendurch.

## 2. Rückfragen werden möglich

- **Ändert:** Stellt Claude eine Frage, wartet der Lauf auf deine
  Antwort, statt mit einer Vermutung weiterzuarbeiten. Das ist der
  Unterschied, der VS Code ausmacht.
- **Adressiert:** Befund 1 (nicht-interaktiver Modus) — den Kern des
  Eindrucks „gleich mächtig wie VS Code".
- **Löst nicht:** Die Werkzeug-Freigabe. Claude arbeitet weiterhin
  ohne zu fragen, ob es einen Befehl ausführen darf.

## 3. Der Chat bekommt dieselben Werkzeuge wie der Worker

- **Ändert:** Der Chat-Container wird so ausgestattet, dass Claude
  dort untersuchen kann, was es untersuchen soll — mindestens das,
  was der Worker hat, plus den lesenden Blick auf Datenbank und
  Container.
- **Adressiert:** Befund 4. Ohne das bleibt jede Analyse im Chat
  Schätzung, weil er nichts nachsehen kann.
- **Löst nicht:** Den fehlenden Gesprächsauftrag (Kandidat 1).
  Werkzeuge ohne Auftrag nützen so wenig wie ein Auftrag ohne
  Werkzeuge.
- **Zu bedenken:** req-055 („Der Worker darf auf das System sehen")
  liegt bereits im Entwurf und löst dieselbe Frage — aber nur für den
  Worker. Statt eines zweiten Requirements wäre es womöglich richtig,
  req-055 auf den Chat auszuweiten, solange es noch im Entwurf liegt.

## 4. Die Skills werden im Chat sichtbar

- **Ändert:** Du siehst im Chat, welche Skills das gewählte Repo
  bietet, und kannst einen auswählen, statt seinen Namen zu kennen.
- **Adressiert:** Befund 3.
- **Löst nicht:** Ob sie dort laufen. Das ist ungeprüft (siehe
  Gegenprobe) und gehört gemessen, bevor etwas gebaut wird.

# Nicht betrachtet

- **Die dreizehn Umgebungs-Bugs.** Sie sind behoben; bug-035 und
  bug-037 warten noch auf die Promotion nach prod.
- **Ob der Chat ein eigenes Modell oder Abo bekommen sollte.** Eigene
  Frage, berührt diesen Eindruck nicht.
- **Die Darstellung der Schritte** (req-049, req-051). Sie ist
  bereits Gegenstand eigener Arbeit.
- **Ob `/capture-requirement` im Chat heute läuft.** Ungeprüft — das
  wäre der erste Versuch, bevor Kandidat 3 lohnt.
