---
id: af-005
app: appbaua
created: 2026-12-09
basiert_auf: af-004
---

# Der Eindruck

> Wir texten sehr oft. Bringt das überhaupt zusätzliche Qualität?

> Was mir vorschwebt ist ein schlanker Prozess mit ev. zusätzlichen
> Verifizierungen asynchron zeitgesteuert oder nach einer bestimmten
> Menge. Wir müssen vermeiden dass eine kleine CSS-Änderung
> (Hintergrundfarbe) 60 Minuten dauert.

Dazu der konkrete Vorschlag: am Ende eines Requirements nur dessen
eigene Tests, pushen ohne Deploy, volle Suite nach dem letzten Lauf oder
alle fünf Requirements, Nachweis in dev asynchron und zeitgesteuert.

# Was ich gefunden habe

## Die Tests fangen fast nie etwas — außer bei Ischenka

| Messung | Ergebnis |
|---|---|
| Läufe mit `error_kind = test-red`, **gesamter Verlauf** | **0** |
| Läufe mit „Tests rot" in der Meldung | **2** — beide *reproduce-first* bei Bugs, also absichtlich rot |
| CI rot, letzte 30 Läufe: **appbaua** | **0 von 30** |
| CI rot, letzte 30 Läufe: **Mitdenka** | **1 von 30** |
| CI rot, letzte 30 Läufe: **Ischenka** | **20 von 30** |

Der Worker liefert praktisch nie rote Tests ab. Das ist kein Zufall,
sondern die Arbeitsanweisung: „Ist die Prüfung rot, arbeite weiter, bis
sie grün ist — committe KEINEN roten Stand." Der Lauf repariert vor der
Abgabe, und req-053 gibt ihm dafür bis zu fünf Versuche.

**Für appbaua und Mitdenka ist die Suite im Deploy damit reine
Wiederholung.** Für Ischenka nicht: Dort fängt die CI etwas, was der
Worker nicht sieht — vermutlich Playwright gegen einen echten Browser,
der auf dem Runner anders läuft als lokal. Die Logs der roten Läufe sind
inzwischen weg, deshalb bleibt das eine Vermutung.

## Die Zeit liegt im Testen, nicht im Deployen

Aus dem letzten Ischenka-Deploy, gemessen:

```
test:    37 min
deploy:   0 min
```

Das Deployment selbst kostet **nichts**. Die 23–38 Minuten je Push sind
die Testsuite, die der Worker vorher schon gefahren hat.

Ischenkas Workflow hat `deploy: needs: test` — jeder Push fährt erst die
komplette Suite (pytest, vitest, Playwright), dann wird gebaut.

## Zwei Pushes je Requirement, beide mit vollem Deploy

```
14:40  req-195: Designprüfungen…      ← Push 1: der Code
15:06  worker: req-195-…md             ← Push 2: Paket nach done/
```

Der zweite Push verschiebt im Wesentlichen eine Markdown-Datei und löst
denselben 37-Minuten-Lauf aus. `paths-ignore: delivery/**` greift nicht,
weil der worker-Commit auch Code enthält.

Je Requirement also: 1× Gate + 2× Deploy = **drei volle Suiten**.

## Alle Fehlschläge kommen vom Nachweis, keiner vom Code

48 Stunden, beide aktiven Repos:

| Repo | Fehlschläge | Grund |
|---|---|---|
| Ischenka | 24 | **Nachweis in dev** |
| Mitdenka | 11 | **Nachweis in dev** |

Kein Testfehler, kein Rate-Limit, kein Push-Problem. Die Ursache ist
arithmetisch:

```
COMMIT_ATTEMPTS = 30 × COMMIT_WAIT_MS 30 s  =  15 Minuten Wartezeit
Ischenkas Deploy                            =  23–38 Minuten
```

Am Beispiel req-196:

```
15:11  Lauf beginnt
15:25  Push → Deploy startet
15:45  Worker gibt auf, Paket → failed/
16:04  Deploy fertig, dev liefert den Stand   ← 19 Minuten zu spät
```

Die Deploys melden dabei alle `success`. Es ist nichts kaputt — der
Nachweis ist nur zu ungeduldig.

## Commits: im üblichen Rahmen

| Requirement | Kriterien | Commits | Pushes |
|---|---|---|---|
| req-193 | 16 | 2 | 2 |
| req-194 | 15 | 2 | 2 |
| req-195 | 12 | 3 | 2 |
| req-196 | 15 | 4 | 2 |

Üblich sind bei einem Ticket dieser Größe 3–8 Commits, geschnitten nach
Code-Struktur statt nach Kriterienliste. Die Zahlen liegen also im
Rahmen. Commits sind ohnehin billig; teuer ist allein der Push.

# Das Muster

**Der Prozess prüft dreimal dasselbe und entscheidet am untauglichsten
Punkt über „fertig".** Die 37 Minuten entstehen durch die wiederholte
Suite, die 35 Fehlschläge dadurch, dass der Nachweis über die Ablage
entscheidet — obwohl der Code in jedem dieser Fälle gut war.

# Was dagegen spricht

**„Die Tests fangen nichts" kann zwei Dinge heißen.** Entweder der
Worker liefert sauber ab — oder die Tests prüfen zu wenig. Bei appbaua
mit 2292 Tests spricht die Menge für die erste Lesart; bei Mitdenka mit
1074 Tests und einem einzigen CI-Treffer in 30 Läufen würde ich die
zweite nicht ausschließen.

**30 Läufe sind eine kleine Stichprobe.** Ein einzelner CI-Treffer, der
einen Produktionsfehler verhindert hätte, wiegt mehr als 29 nutzlose
Durchläufe. Die Zahlen sagen, wie oft es passiert, nicht wie teuer der
Einzelfall wäre.

**Ischenka widerlegt jede pauschale Regel.** 20 von 30 rot heißt: Dort
ist die CI die wirksame Prüfung und das Gate des Workers übersieht
etwas. Eine Vereinheitlichung „Suite nur im Gate" wäre für Ischenka ein
Rückschritt, „nur in der CI" für appbaua.

**Der Nachweis ist unüblich, aber nicht falsch.** Üblich sind E2E-Tests
plus Monitoring — beides setzt einen Menschen voraus, der hinsieht. Hier
gibt es keinen. 53 von 65 Requirements beschreiben Oberfläche, die
Unit-Tests nicht belegen. Befunde wie „die Fähigkeit ist grau" oder „es
gibt in dev weder Karte noch Drinks" hätte ein geschriebener Test so
nicht geliefert.

**Asynchron heißt: die Zuordnung geht verloren.** Prüft eine Sammlung
von fünf Paketen gemeinsam nach, und etwas stimmt nicht, ist unklar,
welches Paket es war. Das ist der Preis des schlanken Prozesses, und er
ist real.

# Kandidaten

## 1. Der Nachweis wartet, bis der Deploy fertig ist

- **Ändert:** Der Worker fragt GitHub, ob für seinen Commit noch ein
  Deploy läuft, statt 15 Minuten blind zu pollen. Läuft keiner mehr und
  dev ist trotzdem alt, ist es ein echter Fehler.
- **Adressiert:** alle 35 Fehlschläge, sofort.
- **Löst nicht:** die 37 Minuten Wartezeit — das Paket wartet dann
  korrekt, aber genauso lange.
- **Aufwand:** klein, eine Abfrage statt einer Schleife. Kein Umbau.

## 2. Pushen ohne Deploy, Deploy wenn die Runde leer ist

- **Ändert:** Der Worker pusht je Paket ohne Deploy (`[skip ci]` oder
  Workflow nur per `workflow_dispatch`). Ist `ready/` leer — oder nach
  N Paketen —, löst er EINEN Deploy aus. Die Suite läuft einmal für
  alle.
- **Adressiert:** die dreifache Suite. Aus neun Durchläufen für drei
  Requirements werden vier. Deine CSS-Änderung dauert dann Minuten.
- **Löst nicht:** die Zuordnung. Ist die Sammel-Suite rot, betrifft es
  mehrere Pakete; req-053 repariert heute nur innerhalb eines Laufs.
- **Offene Frage:** Was passiert mit den Paketen einer roten
  Sammelprüfung? Vorschlag: alle zurück nach `ready/` (nicht `failed/`),
  der nächste Lauf findet sie mit abgehakten Kriterien vor und arbeitet
  nur das Rote nach. Das nutzt genau den Mechanismus, der schon da ist.

## 3. Der Nachweis entscheidet nicht mehr über „fertig"

- **Ändert:** Code grün → `done/`. Der Nachweis läuft danach, als
  eigener Schritt mit eigenem Ergebnis im Verlauf. Scheitert er, wird
  ein Bug daraus, nicht `failed/`.
- **Adressiert:** dass fertige Arbeit wegen eines Nachweis-Problems als
  gescheitert gilt — 35 Mal in 48 Stunden.
- **Löst nicht:** die Frage, wie streng das Tor sein soll. Ein Paket in
  `done/`, dessen Nachweis später scheitert, war vielleicht doch nicht
  fertig.
- **Nebenwirkung:** Die Trennung macht den Nachweis wiederholbar — er
  kann zeitgesteuert über alles laufen, was seit dem letzten Mal
  dazukam.

## 4. Je Repo entscheiden, welche Suite die wirksame ist

- **Ändert:** Bei appbaua und Mitdenka entfällt die Suite im Deploy
  (0 bzw. 1 Treffer in 30). Bei Ischenka entfällt sie im Gate (20 von
  30 Treffer in der CI).
- **Adressiert:** die Wiederholung, ohne Schutz zu verlieren.
- **Löst nicht:** Es braucht eine Einstellung je Repo — eine Regel für
  alle gibt es nach diesen Zahlen nicht.

## 5. Abnahmekriterien als echte E2E-Tests

- **Ändert:** Der Lauf schreibt aus den Kriterien einen Playwright-Test,
  statt eine Prosa-Notiz in den Verlauf. Ischenka hat Playwright schon.
- **Adressiert:** dass der Nachweis eine Momentaufnahme ist — was
  gestern belegt war, ist heute nicht mehr geprüft.
- **Löst nicht:** die Laufzeit; E2E-Tests sind selbst teuer. Und es
  verschiebt Arbeit in jeden Lauf.

# Nicht betrachtet

- **Die Commit-Granularität.** Die Zahlen liegen im üblichen Rahmen, und
  keines der drei Probleme kommt von dort. Eine Schärfung („zusammenfassen
  nur wenn technisch nötig") wäre ein Zweizeiler im Prompt, kein eigenes
  Paket.
- **Ob der Nachweis grundsätzlich bleiben soll.** Nach diesen Zahlen ja:
  Er findet, was Tests nicht finden. Zur Debatte steht seine Umsetzung,
  nicht seine Existenz.
- **Mitdenkas Testsuite selbst** (af-004, Kandidat 1). Unverändert der
  größte Einzelposten, gehört ins Repo Mitdenka.
