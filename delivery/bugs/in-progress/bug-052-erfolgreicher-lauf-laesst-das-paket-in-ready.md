---
id: bug-052
app: appbaua
priority: high
created: 2026-12-06
---

# Beobachtet

Mitdenkas `bug-014-profil-foto-knoepfe.md` wurde in 14 Stunden **fünfmal
bearbeitet** — dreimal mit „success" im Verlauf — und liegt immer noch
in `delivery/bugs/ready/`:

| Lauf | Dauer | Ergebnis |
|---|---|---|
| 05.12. 18:18–19:44 | 1:26 | success |
| 05.12. 22:20–22:55 | 0:35 | error (Rate-Limit) |
| 06.12. 00:35–02:40 | **2:05** | success |
| 06.12. 04:50–05:31 | 0:41 | success |
| 06.12. ab 07:10 | läuft | — |

Zusammen über **4,5 Stunden** für ein Paket, das danach unverändert
wieder bereitliegt.

Der Grund steht in den Commits. Was ein „abgearbeitet"-Commit enthält:

```
e2849e2 (06.12. 04:31)  modified  delivery/release-info/2026-12-06-bug-014-….md
0aeda53 (06.12. 01:40)  added     delivery/release-info/2026-12-06-bug-014-….md
```

**Nur die Release-Info.** Keine Codeänderung, und — entscheidend — das
.md wird nicht aus `ready/` heraus bewegt. Auf dev gilt:

```
ready: 1   in-progress: 0   done: 0   failed: 0
```

Der Lauf meldet also Erfolg, schreibt seine Release-Info, und lässt das
Paket liegen. Der nächste Durchgang findet es in `ready/` und fängt von
vorn an. Die Release-Info vom zweiten Lauf ist `modified`, nicht
`added` — er hat sogar gemerkt, dass es die Datei schon gibt, und sie
überschrieben, statt daraus zu schließen, dass das Paket fertig ist.

Dass die Läufe unterschiedlich lang sind (2:05 vs. 0:41) und beide
„success" melden, deutet darauf hin, dass der Fix selbst mal
zustandekommt und mal nicht — die Release-Info entsteht trotzdem.

# Erwartet

Ein Lauf, der „success" meldet, muss das Paket aus `ready/` heraus
bewegen — nach `done/`, wenn er fertig ist, nach `failed/`, wenn nicht.
Ein Paket, das nach einem erfolgreichen Lauf unverändert in `ready/`
liegt, ist der schlimmste Fall: Es verbraucht jede Nacht Läufe und
Rate-Limit-Kontingent, ohne dass die Warteschlange kürzer wird.

Gelingt das Verschieben nicht (fehlender Ordner, Push abgelehnt), darf
der Lauf NICHT „success" in den Verlauf schreiben: Was nicht abgelegt
ist, ist nicht abgearbeitet.

Ebenso sollte eine bereits vorhandene Release-Info zum selben Paket ein
Warnsignal sein und nicht stillschweigend überschrieben werden — sie
heißt, dass ein früherer Lauf dasselbe schon gemeldet hat.

# Schritte

1. Verlauf nach einem .md filtern, das mehrfach mit „success" erscheint.
2. Auf dev nachsehen, in welchem Ordner das .md liegt.
3. Die „abgearbeitet"-Commits ansehen: Sie enthalten nur die
   Release-Info, keine Verschiebung.

# Hinweis

Dieser Fehler und bug-051 (Nachweis gegen einen Stand ohne die Arbeit)
haben in der Nacht vom 5. auf den 6.12. zusammen rund 5 von 6
Worker-Stunden bei Mitdenka gekostet. Netto wurde ein Paket fertig,
die Warteschlange schrumpfte von 22 auf 21.

# Ursache (gefunden beim Abarbeiten, 06.12.)

Die Nachschau aus bug-046 frischt alle paar Minuten, solange Läufe gehen,
die Vorschau „Nächste Aktivitäten" auf — und die bereitete dafür JEDES
aktive Repo frisch vor: fetch, `reset --hard origin/<branch>`, `clean`.
Auch das Repo, in dem gerade ein Lauf arbeitete. Weg waren dann die
Übernahme nach `in-progress/` und alles noch nicht Committete; der Wurf
nach `done/` ging ins Leere (stillschweigend), und der Abschluss-Commit
trug nur die Release-Info. Beim Abarbeiten dieses Bugs selbst ist das
dreimal passiert (07:35, 07:40, 07:45 laut reflog).

Behoben: Die Vorschau lässt Repos mit laufendem Lauf unangetastet. Dazu
meldet ein Lauf nur noch „success", wenn das Paket im Commit NUR in
`done/` liegt (sonst `failed/` und Fehler im Verlauf), lokal liegengebliebene
Etappen sind kein Erfolg mehr, und eine vorhandene Release-Info zum Paket
wird nicht überschrieben, sondern im Verlauf gemeldet.
