---
titel: "Seiten-Fließband — wo steht eine Handbuchseite gerade auf dem Weg zu „gebaut“?"
datum: 2026-12-24
---

## Problem/Nutzen

Seit req-074/req-075/req-077 ist die **Handbuchseite** die Einheit, in der
appbaua arbeitet: Aus einer Seite auf `ready` entstehen Requirements, sie
werden einzeln gepusht, am Ende läuft einmal die volle Suite, dann EIN
Deploy, dann EIN Nachweis in dev — erst danach gilt die Seite als gebaut.
Das ist ein Ablauf aus sechs, sieben Stationen, der sich über mehrere
Nächte und mehrere Läufe erstreckt.

Wo eine Seite in diesem Ablauf steht, weiß aber nur der Worker selbst — in
zwei JSON-Dateien im Repo, die keine Ansicht der App liest:

- `delivery/guide-built.json` (`lib/guide.ts`, `BuiltEntry`) kennt je
  Kapitel `built`, `handed` und `stopped` samt **Grund**. `chapterVerdict`
  leitet daraus sechs Zustände ab (`draft`, `no-status`, `built`, `handed`,
  `stopped`, `waiting`).
- `delivery/guide-pending.json` (`lib/page-deploy.ts`) führt je Kapitel die
  Requirements, die fertig, aber noch nicht ausgeliefert sind.

In `components/` und `app/` kommt weder „guide“ noch „Handbuch“ vor. Die
Handbuch-Website (publish-guide) zeigt je Seite nur vier grobe Zustände aus
`status` und Git — nicht, *wie weit* eine übergebene Seite ist und *woran*
sie hängt.

Die Folgen sind genau die, die die Ideen-Richtung vermeiden will:

- **Eine angehaltene Seite fällt nicht auf.** `stopped` bedeutet: Der
  Worker fasst die Seite erst wieder an, wenn der Betreiber sie ändert
  (bug-055). Der Grund steht in einer JSON-Datei und einmal im Verlauf. Wer
  diesen Eintrag verpasst, wartet auf eine Seite, an der niemand mehr
  arbeitet. Für ihn sieht das genauso aus wie „ist halt noch dran“.
- **„Übergeben“ ist eine Blackbox.** Von 5 Requirements einer Seite sind 3
  fertig und gepusht, aber nicht deployt, eines liegt in `failed/`, eines
  noch in `ready/`. Diese Lage muss man sich heute aus vier Ordnern und
  einer JSON-Datei zusammensuchen.
- **Der Sammel-Deploy hält Code bewusst zurück** (req-074): Fertiges geht
  erst mit dem letzten Requirement hinaus. Das ist gewollt, aber für den
  Betreiber nicht sichtbar. Er sieht Commits auf `dev` und wundert sich,
  warum dev das Feature noch nicht zeigt.

Mit dem Handbuch arbeitet der Betreiber jetzt hauptsächlich so: „Ich
beschreibe eine Fähigkeit, setze `ready`, und sie wird gebaut.“ Darum ist
das die Stelle, an der Vertrauen am schnellsten entsteht oder verloren
geht.

## Skizze

**Eine Ansicht „Handbuch“ je Repo** (aufklappbar in der Repo-Zeile,
req-030/req-066, oder als eigener Reiter dort), die nur liest:
`guide/map.md`, die Frontmatter der Seiten, `guide-built.json`,
`guide-pending.json` und die Requirements mit `guide: <kapitel>` in den
Ordnern `ready/`, `in-progress/`, `done/` und `failed/`.

**Je Seite ein Fließband**, gruppiert wie in `map.md`, mit festen Stationen
von links nach rechts:

```
Bestellen   ●──────●──────◐──────○──────○──────○
            ready  über-  3/5    Suite  Deploy Nach-
                   geben  fertig               weis
            └ req-091 in failed/: „Kriterium 2: Test rot“  →
```

- Stationen: *Entwurf* · *freigegeben* · *übergeben (n Requirements)* ·
  *abgearbeitet k/n* · *volle Suite* · *Sammel-Deploy* · *Nachweis in dev*
  · *gebaut*. Erledigt = gefüllt, aktuell = halb, offen = leer.
- **Angehalten (`stopped`) ist ein eigener, auffälliger Zustand**: Das Band
  bricht rot ab, daneben steht wörtlich der gespeicherte Grund und der
  Satz „Wird erst wieder angefasst, wenn sich die Seite ändert“. Hält der
  Vermerk wegen einer neueren Worker-Fassung nicht mehr (`stopHolds`),
  steht dort „wird beim nächsten Lauf neu versucht“.
- Unter dem Band die Requirements der Seite als kleine Chips mit ihrem
  Ordner (ready / in Arbeit / fertig, nicht ausgeliefert / failed / done).
  Ein Klick zeigt den letzten Verlaufseintrag dazu — so sieht man das
  *Warum* hinter jedem Stillstand.
- „Fertig, nicht ausgeliefert“ bekommt einen kurzen Hinweis: „wartet auf
  den Sammel-Deploy der Seite (req-074)“. Damit ist der bewusst
  zurückgehaltene Code als Absicht erkennbar und sieht nicht wie ein
  Fehler aus.
- Weicht eine gebaute Seite inzwischen ab (`ready`, Inhalt ≠ `built`), wird
  das Band ab „freigegeben“ wieder leer und trägt den Vermerk „Änderung
  seit Stand <kurzer Commit>“.

**Grenzen, damit nichts aufweicht:**

- Rein lesend. Die Ansicht schreibt weder in `guide/` (gehört dem
  Betreiber) noch in die beiden JSON-Dateien. Sie bietet keinen Knopf
  „Seite neu bauen“ und keinen „Deploy jetzt“.
- Keine neue Datenhaltung: Alles wird aus den vorhandenen Dateien
  abgeleitet. Dafür reichen die schon reinen Funktionen
  `parseBuiltNote`, `chapterVerdict`, `parsePending` und
  `guideOfRequirement` aus `lib/guide.ts` und `lib/page-deploy.ts`.
- Das Band endet bei „gebaut“ in dev. Was danach über das Human-Gate nach
  prod geht, zeigt es nicht — dafür ist die Abnahme-Mappe da.

**Mögliche Ausbaustufe:** Hängt eine Seite länger als N Tage auf derselben
Station oder seit einem Durchgang auf `stopped`, gibt es eine
Telegram-Meldung (req-033) mit Kapitel, Station und Grund.
