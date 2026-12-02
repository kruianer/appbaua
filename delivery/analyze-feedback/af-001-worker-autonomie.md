---
id: af-001
app: appbaua
created: 2026-12-02
---

# Der Eindruck

> Die appbaua-App funktioniert an sich recht gut, ich bin recht
> zufrieden. Aber sie hat des Öfteren Probleme, Fehler zu finden und sie
> zu beheben. Oder der Worker kann was nicht testen, weil eine Library
> fehlt oder sonst was. In der Regel kann das dann Claude Code in VS
> Code lösen. Das verstehe ich nicht, da wir auf dem Worker auch eine
> Claude-Code-Session laufen haben.
>
> Ich habe aber auch viele Beispiele gehabt, wo du mir SSH-Befehle oder
> SQL-Befehle gegeben hast, die ich dann in einer SSH-Session ausführen
> musste und dir das Ergebnis posten musste, um auf den Fehler drauf zu
> kommen. Der Worker läuft ja auf demselben Rechner, wo heute dev und
> prod auch liegen. Da sollte Zugriff von außen eigentlich gar nicht
> notwendig sein.
>
> Was eigentlich mit den ganzen Passwörtern und Access-Token? Die
> liegen jetzt irgendwo auf env-Files. Wäre es hier besser, ein
> zentrales Key-Vault oder Ähnliches zu verwenden?
>
> Es scheint in der Vergangenheit so gewesen zu sein, dass gewisse Tests
> nicht gelaufen sind und fehlerhaft waren und es trotzdem ein
> Deployment gegeben hat. Ich würde mir erwarten, dass der Worker immer
> testet, solange fixt, bis alles passt, und dann rausspielt. Die
> Erwartung wäre, dass dies in 100 % der Fälle funktioniert, auch wenn
> ich lange warten muss.
>
> Ich muss mich noch etwas korrigieren: Wenn die Tests und das
> Deployment nicht durchlaufen, muss er das nicht ewig probieren, bis
> alle meine Rate-Limits verbraten sind — aber ein paarmal kann er
> schon probieren, oder ein Zeitlimit. Bringt natürlich auch nichts,
> wenn nach jeder Korrektur die gleichen Fehler kommen und er nicht
> vorwärts kommt, dann kann er gleich aufhören. Solange er aber bei der
> Fehlerbehebung zumindest Fortschritt macht, sollte er weitermachen.
>
> Ich möchte möglichst große Autonomie für den Worker haben. Er darf
> meinen Code anschauen, Git komplett fernsteuern, er darf auf die
> Container Zugriff haben, auf die Datenbank. Er darf praktisch alles
> machen, was notwendig ist, um eine Version zu machen und alle Fehler
> zu korrigieren. Das Einzige, was wir mal außer vor halten: wenn der
> Linux-Server abgestürzt oder ausgeschaltet ist. Der Worker darf auch
> SSH machen. […] Dabei soll die Security aber trotzdem so sicher wie
> möglich sein. Nur der Worker darf, niemand anderer.

# Was ich gefunden habe

## 1. Dieselbe Claude-Version, ein anderer Körper

Deine Vermutung stimmt: Es ist dieselbe Claude-Code-Session. Der
Unterschied liegt nicht im Modell, sondern in dem, was es um sich herum
vorfindet. Inventar des Worker-Containers (`appbaua-prod-worker-1`,
gemessen am 02.12.):

```
vorhanden: bash git node npm python3 pip3 make gcc g++ perl ssh
FEHLT:     docker  psql  curl  rg  jq
```

Die drei fehlenden Dinge sind genau die, die du nennst: **Container**
(`docker`), **Datenbank** (`psql`), und `curl` für jeden Blick auf eine
laufende App. In VS Code hast du alles davon.

## 2. Der Worker kann sich nicht selbst helfen

```
uid=1001(worker) gid=65533(nogroup)
/usr/bin      NICHT schreibbar
apk-Config    nicht schreibbar
```

Er läuft als unprivilegierter Benutzer in einem fremden Dateisystem. Er
kann ein fehlendes Werkzeug weder nachinstallieren noch umgehen. Was in
VS Code ein `npm i -g pnpm` wäre, ist hier eine Sackgasse.

## 3. Was er an Zugängen hat — und was nicht

```
GITHUB_TOKEN:    gesetzt     (Git-Fernsteuerung: vorhanden)
PG-Variablen:    gesetzt     (aber kein psql, um sie zu benutzen)
Docker-Socket:   FEHLT
SSH-Schlüssel:   FEHLT
```

Bemerkenswert: Die Datenbank-Zugangsdaten sind da, das Werkzeug zum
Zugriff fehlt. Der Zugang ist also halb gebaut.

## 4. Der harte Beleg: 63 Läufe, ein fehlendes Werkzeug

Im Verlauf der letzten 30 Tage (271 Läufe insgesamt):

| | |
|---|---|
| Läufe mit **"Tests nicht ausführbar — ungeprüft"** | **63** |
| davon Mitdenka | 57 |
| davon Knipsa | 6 |
| Grund in allen Fällen | `spawn pnpm ENOENT` |

**23 % aller Läufe** liefen ohne jede Prüfung durch — als "erfolgreich"
verbucht. Seit mindestens dem 7. November, täglich wiederkehrend. Der
Worker merkt es jedes Mal, protokolliert es jedes Mal, und kann nichts
dagegen tun.

Zum Vergleich die echten Fehler im selben Zeitraum: 34 (28 Netzwerk,
4 sonstige, 2 Timeout). Das ungeprüfte Durchlaufen ist also fast
doppelt so häufig wie alle Fehlschläge zusammen — und fällt nicht auf,
weil es grün aussieht.

## 5. Sieben Diagnosen, die nur der Betreiber stellen konnte

Sieben Bugs in `delivery/bugs/done/` tragen die Formulierung
„gemessen" — ihre Ursache wurde **am laufenden System** gefunden, nicht
aus dem Code erschlossen:

| | |
|---|---|
| bug-024 | Werkzeuge im Container inventarisiert |
| bug-026 | `free -m`, OOM-Meldungen im Kernel-Log |
| bug-028 | `which claude` in beiden Containern verglichen |
| bug-029 | `.claude/projects/` eingesehen |
| bug-032 | Schreibtest auf dem Volume |
| bug-035 | `SHELL` und `/bin/bash` geprüft |
| bug-036 | Flex-Verhalten im gerenderten Zustand |

In **jedem** dieser Fälle lief der Befehl über den Betreiber: Er
bekam ihn, führte ihn in seiner SSH-Sitzung aus und gab das Ergebnis
zurück. Keiner dieser Befunde war aus dem Repo allein ableitbar.

Das ist der eigentliche Beleg für den Eindruck. Es fehlt nicht
Intelligenz und nicht einmal in erster Linie Autonomie — es fehlt der
**Blick auf das laufende System**. Der Worker arbeitet blind gegenüber
dem, worin er läuft.

Der Betreiber merkt zu Recht an: Der Worker läuft auf demselben
Rechner wie dev und prod. Für diese Messungen bräuchte es keinen
Zugriff „von außen", nur einen Blick nach nebenan.

## 6. Die Geheimnisse: 46 Werte in 11 Dateien

```
11 env-Dateien unter ~/<app>-env/{dev,prod}.env
156 Variablen gesamt
 46 davon echte Geheimnisse (TOKEN, SECRET, PASSWORD, KEY)
```

Rechte: `-rw-------`, Eigentümer `kruianer`. Das ist für Dateien
korrekt gesetzt — niemand außer dem Betreiber und root liest sie.

Zwei Beobachtungen:

- **Einige Werte sind in dev und prod identisch.** Mindestens fünf
  Geheimnisse kommen doppelt vor. Wird eines davon in dev
  kompromittiert, ist prod mit betroffen.
- **Es gibt keinen Wechsel.** Kein Datum, keine Historie, kein Weg
  festzustellen, wann ein Token zuletzt erneuert wurde oder ob er
  noch gebraucht wird.

## 7. Ungeprüft wird ausgeliefert — und zwar als Regelfall

Der Verdacht trifft zu, aber die Lage ist eine andere als vermutet.
Gemessen über **90 Tage**:

| | |
|---|---|
| Läufe mit **roter** Test-Suite | **0** |
| Läufe mit **ungeprüfter** Test-Suite | **298** |

Es gab in drei Monaten **keinen einzigen** Fall, in dem ein Paket
wegen fehlgeschlagener Tests zurückgehalten wurde. Nicht, weil immer
alles grün war — sondern weil 298-mal gar nicht geprüft wurde.

**Der Code sagt, warum.** `lib/execute-step.ts` kennt vier
Gate-Zustände, aber nur einer hält auf:

```
if (gate.status === "red") { … parkFailed … return error }
```

`not-runnable` — „Tests nicht ausführbar" — läuft durch. Der Lauf
schreibt die Release-Info, committet, pusht. Der Push löst
`deploy.yml` aus. Die einzige Spur ist ein Vermerk im Verlauf:
`(Tests nicht ausführbar — ungeprüft: …)`.

**Und bei rot gibt es genau einen Versuch.** `execute-step.ts`
dokumentiert es selbst:

> Red gets one repair attempt in the same run. What is still red
> afterwards is NOT finished.

Ein Reparaturversuch, dann wird das Paket nach `failed/` geparkt. Kein
zweiter Anlauf, kein Nachfassen am nächsten Tag — es bleibt liegen,
bis jemand es bemerkt.

Die Erwartung des Betreibers („solange fixen, bis alles passt") ist
also an **zwei** Stellen nicht erfüllt: Was nicht geprüft werden kann,
wird ausgeliefert; und was rot ist, bekommt einen Versuch statt
beliebig vieler.

## 8. Das Gate prüft den falschen Gegenstand

`.github/workflows/deploy.yml`, Job `test`:

```
npm ci · npm run lint · npm run typecheck · npm test
```

Alles auf dem Runner, gegen den Quelltext. **`Dockerfile.worker` wird
nie gebaut und nie gestartet.** Ein fehlendes Werkzeug im Image ist in
CI unsichtbar.

## 9. Es ist das siebte Mal

Bugs mit demselben Muster, chronologisch:

| | |
|---|---|
| bug-006 | playwright-core fehlt im Worker-Container |
| bug-010 | vitest fehlt im Worker-Container |
| bug-016 | Worker-Container ohne bash |
| bug-018 | Worker-Container sammelt Zombie-Prozesse |
| bug-024 | Worker-Container ohne Systemwerkzeuge |
| bug-035 | Chat hat keine Shell |
| — | `pnpm` fehlt (63 Läufe, **noch nicht erfasst**) |

Jeder einzeln erfasst, jeder einzeln behoben, jeder nach demselben
Ablauf: Es fällt auf, es wird gemeldet, ein Lauf baut es ein.

## 10. Das war schon einmal erkannt

`delivery/idea/worker-koerper-selbsttest-und-rueckfallebene.md`,
**24.09.2026** — zweieinhalb Monate alt. Sie benennt vier der Bugs oben
und schreibt:

> Das Gate prüft, was der Worker denkt — nicht, womit er arbeitet.

Sie wurde nie umgesetzt. Seither kamen drei weitere Fälle dazu.

# Das Muster

**Der Worker arbeitet blind gegenüber dem System, in dem er läuft — er
sieht nur das Repo, nie die Maschine.** Was er nicht sehen kann, kann
er nicht diagnostizieren; was er nicht diagnostizieren kann, meldet er
als fertig oder als unverständlichen Fehler.

Das erklärt beide Hälften des Eindrucks:

- **Warum VS Code es löst:** Nicht wegen besserer Intelligenz, sondern
  weil dort jemand sitzt, der `docker exec`, `psql` und `free -m`
  eintippen kann. In allen sieben gemessenen Fällen (Befund 5) war der
  Betreiber dieses Augenpaar.
- **Warum es im Worker nicht klappt:** Ihm fehlen genau diese
  Werkzeuge (Befund 1), und er kann sie sich nicht holen (Befund 2).
  Also protokolliert er, was er sieht — und das ist zu wenig.

Der Körper ist dabei nur die eine Hälfte: Er ist fest gebaut und
niemand prüft, ob er noch zur Arbeit passt (Befunde 4, 9, 10). Die
andere Hälfte ist der fehlende Blick nach außen.

**Und daraus folgt der schwerwiegendste Befund:** Weil der Worker
weder sehen noch sich helfen kann, wurde ihm beigebracht,
weiterzulaufen, wenn er nicht prüfen kann (Befund 7). Das ist keine
Nachlässigkeit, sondern eine bewusste Entscheidung — req-025 wollte
verhindern, dass „wir konnten nicht prüfen" wie „es ist kaputt"
behandelt wird. Die Absicht war richtig, die Folge ist es nicht: In
90 Tagen wurde **298-mal ungeprüft ausgeliefert**, und niemand hat es
bemerkt, weil es grün aussah.

# Was dagegen spricht

**Die einfachere Erklärung zuerst — und sie trägt teilweise.** Ein Teil
der 63 Läufe ist kein appbaua-Problem: Mitdenka deklariert `pnpm` als
Testbefehl. Wer ein Repo mit einem Paketmanager aufsetzt, den der
Worker nicht hat, erzeugt diesen Zustand selbst. Ein Teil der Lösung
gehört also in die Repos, nicht in den Worker.

**Mehr Autonomie löst das Hauptproblem nicht von allein.** Dürfte der
Worker `pnpm` nachinstallieren, wäre es in diesem Container behoben —
bis zum nächsten Deploy, der ihn neu baut. Ohne eine Stelle, an der die
Nachinstallation dauerhaft festgehalten wird, entsteht eine Schleife:
jeden Tag dasselbe Nachrüsten.

**Die 63 Läufe sind kein Beleg für fehlende Rechte, sondern für
fehlende Sichtbarkeit.** Niemand hat gemerkt, dass ein Repo seit vier
Wochen ungeprüft durchläuft. Auch ein allmächtiger Worker hätte das
nicht von selbst zum Thema gemacht — er hat es ja protokolliert. Mehr
Rechte hätten hier nichts geändert; ein Alarm schon.

**„Nur der Worker darf" ist nicht vollständig erreichbar.** Wer
Zugriff auf den Docker-Socket hat, ist auf dem Host praktisch root —
das war die Begründung für bug-005 und für den getrennten
`health-agent`. Ein Worker mit Socket-Zugriff kann jeden anderen
Container lesen, ändern und dessen Geheimnisse sehen. Das lässt sich
eingrenzen, aber nicht wegdefinieren. Die ehrliche Formulierung ist
nicht „so sicher wie möglich", sondern: **Welchen Schaden akzeptieren
wir, wenn ein Lauf entgleist?**

**Zu Befund 7 — „100 % der Fälle" hat eine Kehrseite.** Ein Worker,
der niemals ungeprüft ausliefert, bleibt stehen, sobald ein Werkzeug
fehlt. Heute liefe Mitdenka seit dem 7. November gar nicht mehr —
statt 57 ungeprüfter Läufe gäbe es 57 blockierte Pakete. Das ist
*richtiger*, aber es ist nicht folgenlos: Ohne Kandidat 3
(Selbsttest und Image-Gate) verwandelt sich ein stilles Problem in einen
lauten Stillstand. Der Betreiber sagt „auch wenn ich lange warten
muss" — er sollte wissen, dass das in diesem Fall Wochen bedeutet
hätte.

**Fortschritt als Abbruchkriterium ist richtig gedacht — aber heute
nicht messbar.** Der Betreiber hat es selbst präzisiert: weitermachen,
solange es vorangeht; aufhören, wenn dieselben Fehler wiederkehren.
Das ist besser als eine feste Zahl (willkürlich) oder ein Zeitlimit
(misst Dauer, nicht Nutzen).

Der Haken steckt in `lib/test-gate.ts`. `TestGateResult` liefert:

```
status: GateStatus      // green | red | no-command | not-runnable
command: string | null
reason: string          // "Short, loggable cause"
```

**Keine Zahl.** Wie viele Tests fehlschlugen, steht nirgends — nur ein
Text. Zwei Läufe zu vergleichen hieße heute, zwei Fehlertexte zu
vergleichen, und das ist unzuverlässig: Ein identischer Text kann
Stillstand bedeuten oder eine andere Ursache mit gleichem Wortlaut.

Fortschrittsmessung verlangt also eine Vorarbeit: Das Gate muss zählen,
was fehlschlägt, nicht nur berichten, *dass* etwas fehlschlägt. Ohne
diese Zahl bleibt nur die feste Obergrenze — die der Betreiber zu Recht
als zweite Wahl bezeichnet hat.

**Zum Key-Vault — die Frage ist berechtigt, aber nicht die dringendste.**
Die env-Dateien liegen mit `-rw-------` unter dem Benutzerkonto des
Betreibers; das ist korrekt gesetzt. Ein Vault brächte Wechsel,
Historie und einen Ort statt elf — alles Vorteile, aber keiner davon
behebt ein heutiges Leck. **Zwei Dinge wiegen schwerer als die
Ablageform:** dass Werte zwischen dev und prod geteilt werden (ein
kompromittiertes dev zieht prod mit), und dass nie gewechselt wird.
Beides lässt sich ohne Vault angehen. Ein Vault, der diese zwei
Probleme nicht löst, verschiebt sie nur in ein schöneres Gehäuse.

Hinzu kommt: Ein Vault, auf den der Worker zugreifen darf, ist für
einen entglittenen Lauf dasselbe Ziel wie die env-Dateien — nur mit
mehr Geheimnissen an einem Ort.

**Gegen meinen eigenen Befund Nr. 9:** Sieben Fälle in neun Monaten
sind nicht dramatisch viele. Man kann das als normales Wachsen eines
Systems lesen. Was es dennoch zu einem Muster macht, ist nicht die
Zahl, sondern dass jeder Fall **denselben Weg** nahm — und dass der
Befund seit September bekannt ist, ohne dass sich etwas änderte.

# Kandidaten

Sortiert nach Wirkung, nicht nach Aufwand.

## 1. Ungeprüft wird nicht ausgeliefert

- **Ändert:** Zweierlei.

  **Was nicht geprüft werden kann, wird nicht gepusht.**
  `not-runnable` hört auf, ein Durchlassgrund zu sein — es wird
  gemeldet, wie ein roter Lauf.

  **Bei rot gibt es mehrere Reparaturversuche, und der Abbruch hängt
  am Fortschritt.** Der Worker macht weiter, solange die Zahl der
  fehlschlagenden Tests sinkt; er hört auf, wenn zwei Versuche
  hintereinander nichts bewegen. Dazu eine Obergrenze als Netz — nicht
  als eigentliche Bremse, sondern damit ein unerkannter Sonderfall das
  Abo nicht leert.

  **Voraussetzung:** Das Gate muss zählen, was fehlschlägt (siehe
  Gegenprobe). Heute liefert es nur einen Text, und Texte zu
  vergleichen ist kein verlässliches Fortschrittsmaß.
- **Adressiert:** Befund 7 (298 ungeprüfte Auslieferungen in 90 Tagen,
  ein Reparaturversuch) — die Erwartung „geprüft oder gar nicht",
  ohne dabei das Abo zu verbrennen.
- **Löst nicht:** Die Ursache. Ohne Kandidat 3 bleibt Mitdenka
  dann eben stehen, statt ungeprüft zu laufen. Richtiger, aber nicht
  gelöst — diese beiden gehören zusammen.

## 2. Der Worker darf auf das System sehen, in dem er läuft

- **Ändert:** Er bekommt die Werkzeuge, mit denen sich ein Befund am
  laufenden System erheben lässt — Container ansehen, Datenbank
  abfragen, eine URL abrufen, Speicher und Logs lesen. Nicht
  „irgendwas ausführen dürfen", sondern **nachsehen können**.

  Lesend reicht für alle sieben Fälle aus Befund 5. Ein schreibender
  Zugriff (Container neu starten, Migration fahren) ist eine eigene,
  spätere Frage.

  Der Weg dorthin ist bereits da: Der `health-agent` läuft seit
  req-032 als einziger Dienst mit Docker-Zugang und nimmt genau fünf
  feste Aufrufe entgegen. Ihn um die lesenden Auskünfte zu erweitern,
  die der Worker braucht, ist sicherer als ein Docker-Socket im
  Worker-Container — und es war die Begründung für bug-005.
- **Adressiert:** Befund 5 (die sieben Diagnosen), Befund 1 und 3
  (fehlende Werkzeuge, halb gebauter Zugang) — und damit die Hälfte
  des Eindrucks, die VS Code heute abdeckt.
- **Löst nicht:** Fehlende Werkzeuge für die *Arbeit* (pnpm). Sehen
  ist nicht bauen.

## 3. Der Körper wird geprüft — vor dem Ausrollen und vor dem Lauf

- **Ändert:** Zwei Prüfungen derselben Frage („hat der Worker, was er
  braucht?"), an den zwei Stellen, wo sie etwas verhindern kann:

  **Beim Ausrollen** baut `deploy.yml` das `Dockerfile.worker` und
  fährt darin einen Selbsttest. Ein Image ohne die nötigen Werkzeuge
  wird nicht ausgerollt. Heute prüft der `test`-Job nur den Quelltext
  auf dem Runner — das Image wird nie gebaut (Befund 8).

  **Vor dem Lauf** stellt der Worker fest, ob er hat, was *dieses*
  Repo verlangt. Fehlt etwas, ist das ein Befund, kein stilles
  Durchlaufen — er legt einen Bug an, statt „erfolgreich" zu melden.

- **Adressiert:** Befund 4 (63 Läufe, ein fehlendes Werkzeug),
  Befund 8 (Gate prüft den falschen Gegenstand), Befund 9 (das Muster
  der sieben Fälle), Befund 10 (die liegengebliebene Idee).
- **Löst nicht:** Das Beschaffen des Werkzeugs. Beide Prüfungen machen
  die Lücke sichtbar, sie schließen sie nicht — das bleibt ein
  bewusster Schritt am `Dockerfile.worker`.

## 4. Geheimnisse trennen und wechseln, bevor sie umziehen

- **Ändert:** Zwei Dinge, die unabhängig von der Ablageform wirken:
  jedes Geheimnis existiert **getrennt für dev und prod** (heute sind
  mindestens fünf identisch), und jedes trägt ein Datum, damit
  sichtbar wird, was seit wann unverändert ist.
- **Adressiert:** Befund 6 (46 Geheimnisse, geteilte Werte, kein
  Wechsel).
- **Löst nicht:** Den einen Ort statt elf. Das wäre ein Vault — und
  der lohnt sich erst, wenn diese zwei Punkte stehen; vorher
  verschiebt er das Problem nur (siehe Gegenprobe).

## 5. Repos sagen ihre Systemanforderungen selbst an

- **Ändert:** `delivery/stack.md` bekommt einen Abschnitt
  "Systemanforderungen". Der Worker liest ihn beim Selbsttest
  (Kandidat 1) und das Image-Gate (Kandidat 2) prüft dagegen.
- **Adressiert:** Die Teilschuld der Repos aus der Gegenprobe — wer
  `pnpm` verlangt, sagt es an, statt es den Worker herausfinden zu
  lassen.
- **Löst nicht:** Bestehende Repos, bis jemand den Abschnitt nachträgt.

# Nicht betrachtet

- **Die Ausweitung auf prod auf eigenem Server.** Sie gehört in die
  Analyse, sobald entschieden ist, welche Kandidaten kommen — der
  zweite Schritt sieht anders aus, je nachdem ob der Worker dann
  SSH-Zugang zu einem fremden Rechner braucht oder dort ein eigener
  läuft. Eine Vorüberlegung steht unten.
- **Die 28 Netzwerkfehler** der letzten 30 Tage. Eigene Ursache
  (Beelink-Instabilität), eigenes Thema.
- **Ob der Worker *mehr* Autonomie überhaupt braucht, um seine
  eigentliche Arbeit zu tun.** 208 von 271 Läufen liefen sauber. Die
  Autonomiefrage stellt sich für die Ränder, nicht für den Normalfall —
  das sollte bei der Entscheidung mitgedacht werden.

# Vorüberlegung: prod auf eigenem Server

Der Betreiber hat die Frage beantwortet und sie damit entschärft: Ein
künftiger prod-Server sähe aus wie der heutige dev-Rechner, nur mit
prod-Containern; der dev-Rechner behielte die dev-Container. Es bliebe
also bei der heutigen Bauweise, nur zweimal — und es steht nicht
unmittelbar an.

Daraus folgt für den Zuschnitt:

**Kein Kandidat muss darauf warten.** Alle fünf wirken auf dem Rechner,
auf dem der Worker steht. Zieht prod um, zieht ein zweiter Worker mit —
und findet dort dieselbe Lösung vor.

**Kandidat 1 wird dadurch sogar einfacher.** Wenn der Worker ohnehin
nur das System sehen muss, auf dem er selbst läuft, braucht es keinen
SSH-Zugang zu einem fremden Rechner und keine Schlüsselverwaltung über
Maschinengrenzen. Der Betreiber hat damit recht: „Da sollte Zugriff von
außen eigentlich gar nicht notwendig sein."

**Kandidat 4 wird dadurch dringender.** Zwei Rechner heißt zwei Sätze
Geheimnisse. Werden sie vorher getrennt, ist der Umzug eine
Kopieraufgabe; werden sie es nicht, zieht die Vermischung mit um.

Ein Punkt, der dann neu zu klären wäre, heute aber nicht: Wer deployt
nach prod, wenn der prod-Worker auf dem prod-Rechner sitzt? Das berührt
das Human-Gate aus `devops.md` und gehört entschieden, wenn es so weit
ist — nicht jetzt auf Vorrat.
