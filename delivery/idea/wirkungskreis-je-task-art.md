---
titel: "Wirkungskreis je Task-Art — „ändert keinen Code“ ist heute nur eine Bitte"
datum: 2026-12-10
---

## Problem/Nutzen

Mehr als die Hälfte der Task-Arten verspricht, **nichts am Repo zu
ändern**: Security (req-014), Ideen (req-011), Feedback (req-043),
Business Requirements (req-060), Freigegebene Ideen (req-058),
Erinnerung an alte Ideen (req-057), Code-Review. CLAUDE.md sagt es
ausdrücklich („Der Task ändert keinen Code“). Durchgesetzt wird das an
genau einer Stelle: im Prompt-Text. `lib/claude-runner.ts` enthält den
Satz in acht Varianten („Ändere KEINEN Code, committe und pushe
NICHTS“, „Ändere sonst NICHTS in diesem Repo …“) — und startet jeden
dieser Läufe trotzdem mit genau denselben Rechten wie einen Bugfix:
`--dangerously-skip-permissions` (Zeile 840), volle Shell, Netz,
`GITHUB_TOKEN`, Push auf `dev` und damit den dev-Deploy. Danach prüft
niemand, ob der Lauf sich an seine Zusage gehalten hat;
`lib/execute-step.ts` vergleicht nicht, welche Dateien sich tatsächlich
geändert haben.

Das wiegt doppelt, weil gerade diese Task-Arten **fremden Text** lesen:
Feedback und Business Requirements sind freier Text, Ideen werden
übernommen, der Security-Task liest Logs und Konfiguration, die
KI-Loganalyse (req-035) verarbeitet, was Besucher in überwachte Apps
schreiben. Die Code-Reviews vermerken seit 2026-09-01 durchgehend
„Prompt-Injection aus fremden Logs“ als offenen Punkt, und der
Security-Bericht vom 2026-12-09 (Finding 3) hält fest: „Jeder
Claude-Lauf kann gültige prod-Sitzungen lesen … auch solche, die fremde
Repo-Inhalte verarbeiten (Prompt-Injection)“. Ein einziger
untergeschobener Satz in einer Feedback-Datei reicht, und ein
„lesender“ Lauf pusht Code nach `dev`.

Für den öffentlichen Einsatz (Ideen-Richtung: rock-solid) ist das die
falsche Reihenfolge: Die Zusage steht im Text, aber die Rechte geben
alles her. Und nachvollziehbar ist es auch nicht — der Betreiber sieht
nirgends, was ein Lauf überhaupt *hätte* tun dürfen und was er
tatsächlich getan hat.

## Skizze

**1. Wirkungskreis als Eigenschaft der Task-Art.** Jede Task-Art
bekommt im Code ein festes, kleines Profil mit drei Stufen:

| Stufe | Darf | Beispiele |
|---|---|---|
| **liest** | Repo lesen, `systemblick`, keine Schreibrechte | Code-Review-Analyse, Loganalyse |
| **legt ab** | nur Dateien unter festgelegten Pfaden anlegen/verschieben | Ideen → `delivery/idea/`, Security → `delivery/security/`, Feedback → `delivery/requirements/draft/`, `delivery/bugs/`, `delivery/feedback/done/` |
| **baut** | Code ändern, testen, committen, pushen | Bugs, Requirements |

Das Profil wohnt neben dem Prompt in `lib/claude-runner.ts`, damit
Auftrag und Rechte nicht auseinanderlaufen.

**2. Durchsetzen statt bitten — zweistufig, damit es einfach bleibt.**
- *Vorher:* Läufe der Stufen „liest“/„legt ab“ starten nicht mehr mit
  `--dangerously-skip-permissions`, sondern mit einer
  Werkzeug-Freigabeliste der Claude-CLI (`--allowedTools`/
  `--disallowedTools`, z. B. kein `git push`, kein `curl`) und ohne
  `GITHUB_TOKEN` in der Umgebung. Den Commit macht — wie heute schon
  bei den Ablage-Tasks — der Worker selbst.
- *Nachher (das eigentliche Netz):* Nach dem Lauf vergleicht der Worker
  `git status --porcelain` mit dem Profil. Liegt eine Änderung
  außerhalb der erlaubten Pfade, wird **nichts** committet, die
  Arbeitskopie zurückgesetzt und der Lauf als „Grenze überschritten“
  im Verlauf gemeldet — mit der Liste der Dateien, die er nicht hätte
  anfassen dürfen. Das wirkt auch dann, wenn die Werkzeug-Freigabe
  eine Lücke hat.

**3. Sichtbar machen.** Im Menüpunkt „Tasks“ eine kleine Matrix
Task-Art × {liest fremden Text, schreibt Dateien, pusht, sieht
Geheimnisse} als farbige Punkte — auf einen Blick, welche Task-Art
was darf. Jeder Verlaufseintrag eines Laufs trägt ein Abzeichen mit
seiner Stufe; eine Grenzverletzung erscheint rot und geht über
Telegram (req-033) raus, weil sie entweder ein Fehler im Prompt oder
ein Angriff ist — beides will der Betreiber sofort wissen.

**Abgrenzung:** Die Idee trennt nicht Chat und Worker in verschiedene
Container und ändert nicht die Geheimnis-Verwaltung (req-056, Security
Finding 2) — sie ist der kleinere, sofort machbare Schritt davor. Die
„baut“-Stufe bleibt wie heute; Testgate und Human-Gate sind nicht
berührt. Ob die Freigabeliste der CLI für alle Fälle reicht, ist eine
Annahme — darum trägt die Prüfung im Nachhinein die Last, nicht sie.
