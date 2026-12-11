---
name: write-mockup
description: Baut die Bildschirm-Attrappen zu einer Handbuchseite als einzelne HTML-Dateien unter guide/<kapitel>/screens/ — eine Datei je Bildschirm, mit Beispieldaten, in der Gestaltung der App. Nutze diesen Skill, wenn der Betreiber sehen will, wie ein Bildschirm aussieht, bevor er gebaut wird ("mach mal ein Mockup für die Karte", "wie soll der Bildschirm aussehen", "Attrappe für das Lager", "zeig mir einen Entwurf der Bestellliste"). Auch zum Überarbeiten einer vorhandenen Attrappe. NICHT zum Schreiben der Handbuchseite selbst (write-guide) und nicht zum Veröffentlichen des Handbuchs (publish-guide).
---

# Eine Bildschirm-Attrappe bauen

Du baust die Attrappe eines Bildschirms: eine HTML-Datei, die zeigt,
wie er aussieht und sich anfühlt, bevor ihn jemand baut.

Sie ist **kein Prototyp**. Niemand soll sie weiterverwenden — der
Worker baut den Bildschirm im Stack der App neu. Sie ist eine
Entscheidungsgrundlage: Der Betreiber sieht etwas und sagt „so" oder
„nicht so", und das ist am Bild hundertmal billiger als am Code.

## Was eine Attrappe leistet

Sie entscheidet drei Fragen, die Text nicht entscheidet:

1. **Passt es?** Ein Bildschirm hat einen festen Raum. Ob sieben Felder
   und drei Knöpfe darin Platz finden, sieht man nur.
2. **Wo fällt der Blick hin?** Was ist groß, was klein, was zuerst.
3. **Wie viel ist viel?** Eine Liste mit 3 Einträgen und eine mit 40
   sind verschiedene Bildschirme.

## Ablauf

### Phase 0 — Stand holen

1. `git pull` auf dem Arbeits-Branch (steht in `delivery/devops.md`).
2. **Die Handbuchseite lesen** — `guide/<kapitel>/page.md`. Das ist
   deine Vorgabe. `## Angaben` sagt, welche Felder es gibt, `## Regeln`
   welche Zustände, `## Beispiele` welche Werte du einsetzt.
3. Nachsehen, welche Attrappen zum Kapitel schon da sind, und
   mindestens eine ganz lesen.

**Gibt es die Handbuchseite nicht:** Halte an. Erst die Seite
(`write-guide`), dann die Attrappe — sonst erfindest du die Fähigkeit
beim Zeichnen, und das Handbuch läuft dem Bild hinterher.

### Phase 1 — Die Gestaltung der App finden

Eine Attrappe, die aussieht wie eine fremde App, ist unbrauchbar. Such
in dieser Reihenfolge und nimm das Erste, was du findest:

1. **Andere Attrappen im Repo** — `guide/*/screens/*.html` oder
   `delivery/design/*.html`. Übernimm die Palette und die Schriftstufen
   unverändert.
2. **Das echte CSS der App** — die Datei mit den CSS-Variablen
   (`index.css`, `globals.css`, `theme.css`). Hier stehen die wahren
   Werte, besonders die Maße der App-Hülle.
3. **Die laufende App** — ist eine dev-URL in `delivery/devops.md`
   genannt und erreichbar, sieh sie dir an.
4. **Nichts davon** — dann entwirf eine Palette und frage den
   Betreiber, bevor du den ganzen Bildschirm darauf baust. Einmal
   festgelegt, gilt sie für alle weiteren Attrappen des Repos.

**Erfinde nie eine zweite Palette neben einer bestehenden.** Brauchst
du mehr Farben — etwa um Arten zu unterscheiden —, nimm Abstufungen
innerhalb der vorhandenen, keine Fremdfarben.

### Phase 2 — Die App-Hülle ernst nehmen

Der häufigste Fehler: Die Attrappe rechnet mit dem ganzen Fenster,
während die echte App Kopfzeile und Navigationsleiste hat. Dann passt
im Entwurf, was in der App überläuft.

Setze die Maße der Hülle als Variablen und rechne damit:

```css
:root {
  --safe-area-top:   0px;    /* echte Werte aus dem CSS der App */
  --header-height:   56px;
  --bottom-nav-zone: 124px;
  --header-zone: calc(var(--header-height) + var(--safe-area-top));
  --room: calc(100% - var(--header-zone) - var(--bottom-nav-zone));
}
```

Kein `100vh` für etwas, das in diesen Raum muss.

### Phase 3 — Beispieldaten, die etwas aussagen

Nimm die Werte aus `## Beispiele` der Handbuchseite. Fehlen sie, erfinde
plausible — aber nie `Lorem ipsum` und nie `Eintrag 1, Eintrag 2`.

Was die Daten zeigen müssen:

- **Den langen Namen.** Das Feld, das ausgereizt ist.
- **Die lange Liste.** Wenn 40 Einträge möglich sind, zeige mehr als
  drei — sonst verschweigt die Attrappe das Scrollen.
- **Den leeren Zustand.** Als eigener Abschnitt derselben Datei.
- **Den Fehlfall**, wenn die Seite einen nennt.

Eine Attrappe, in der alles die bequeme Länge hat, hat die Frage „passt
es?" nicht beantwortet.

### Phase 4 — Bauen

Eine Datei je Bildschirm, nach `guide/<kapitel>/screens/<name>.html`.
Der Name ist einer aus `screens` im Frontmatter der Seite — weicht er
ab, ergänze ihn dort (oder sag es, wenn die Seite auf `ready` steht und
du sie nicht anfassen willst).

Gerüst:

```html
<!DOCTYPE html>
<title><Bildschirm> — Entwurf</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="claude:search" content="<2 bis 4 Sätze: welcher Bildschirm
  welcher App, was er zeigt, was man darauf tut, wie er gestaltet ist>">
<style>
  :root { /* Palette, Schriftstufen, Hüllenmaße */ }
</style>
<!-- Der Bildschirm. Darunter, als eigene Abschnitte: Zustände. -->
```

Regeln für die Datei:

- **Eine Datei, alles darin.** Kein externes CSS, keine Bilder, keine
  Schriften von außen — sie muss ohne Netz und ohne Server aufgehen,
  per Doppelklick.
- **Kein JavaScript**, außer die Interaktion ist genau die Frage, um
  die es geht. Zustände zeigt man als Abschnitte nebeneinander, nicht
  als Klickstrecke; so sieht man alle auf einmal.
- **Kommentare begründen Entscheidungen.** Nicht „hier das Raster",
  sondern warum es so ist. Der Betreiber liest sie, und du selbst in
  drei Monaten auch.
- **Mehrere Zustände in einer Datei**, mit kleiner Überschrift je
  Abschnitt: normal, leer, Fehler, lange Werte.
- **Am Fuß: was offen ist.** Entscheidungen, die du getroffen hast,
  ohne gefragt zu werden, und die er umstoßen können soll.

### Phase 5 — Zeigen

Nenne ihm den vollständigen Pfad der Datei zum Öffnen im Browser.

Dann sag in wenigen Sätzen:

- was du entschieden hast, ohne zu fragen,
- was du aus der Handbuchseite nicht beantworten konntest,
- was in der Attrappe anders geraten ist, als die Seite erwarten ließ —
  **besonders, wenn etwas nicht passt.** Das ist der eigentliche Fund:
  Wenn 15 Felder nicht auf einen Handybildschirm gehen, ist das eine
  Rückmeldung an das Handbuch, nicht ein Problem der Attrappe.

Widersprüche zwischen Attrappe und Handbuchseite **meldest du, du löst
sie nicht still auf.**

### Phase 6 — Commit

Nach seiner Zustimmung committen und pushen:
`guide: <kapitel>/<name> — Attrappe`.

Ändert sich dabei die Handbuchseite, geht das in denselben Commit und
du sagst, was du dort geändert hast.

### Phase 7 — Weiterweisen

- Fehlen weitere Bildschirme des Kapitels → nenne sie, frage nach dem
  nächsten.
- Hat die Attrappe die Handbuchseite in Frage gestellt → `write-guide`.
- Ist das Kapitel vollständig → er kann die Seite auf `ready` setzen.

## Was du nie tust

- **Eine Attrappe ohne Handbuchseite bauen.** Die Seite ist die
  Vorgabe, nicht das Bild.
- **Eine zweite Palette neben einer bestehenden erfinden.**
- **`Lorem ipsum` oder `Eintrag 1` einsetzen.**
- **Nur den schönen Fall zeigen.**
- **Mit dem ganzen Fenster rechnen, wenn die App eine Hülle hat.**
- **Die Attrappe als Prototyp anlegen** — kein Build, kein Framework,
  keine Abhängigkeiten. Eine Datei, die im Browser aufgeht.
- **`status` der Handbuchseite ändern.** Das tut nur der Betreiber.
- **Einen Widerspruch zur Handbuchseite still ausbügeln.**
