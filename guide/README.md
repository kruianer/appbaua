# guide/ — das Handbuch einer App

Hier steht, was die App aus Sicht des Nutzers kann. Dieser Ordner
gehört dem Betreiber; der Worker liest ihn und schreibt nie hinein.

## Aufbau

```
guide/
  map.md                 die Landkarte: alle Fähigkeiten mit einem Satz
  <kapitel>/
    page.md              die Handbuchseite
    screens/
      <bildschirm>.html  die Attrappe, ein Bildschirm je Datei
```

## Status: was der Worker umsetzt

Im Frontmatter jeder Seite steht `status`. **Nur der Betreiber setzt
ihn**, und es gibt genau zwei Werte:

| Wert | Bedeutung | Worker |
|---|---|---|
| `draft` | Ich arbeite noch daran | **rührt sie nicht an** |
| `ready` | Übergeben, bau das | setzt um |

So lassen sich Seiten vorarbeiten: Was fertig ist, geht auf `ready`;
der Rest bleibt auf `draft` liegen, auch mitten in einem Satz. Beides
auf `main`, kein eigener Branch nötig.

Einen dritten Wert gibt es nicht. **„Gebaut" schreibt niemand hin** —
die Ansicht leitet es aus dem Git-Vergleich ab: liegt der Stand der
Seite auf `main` vor dem Commit, den der Worker zuletzt dafür gebaut
hat, ist sie umgesetzt. Darum kann der Worker nie in eine Datei des
Betreibers schreiben.

In der Ansicht sind es vier Zustände — aus zwei Quellen: dem Feld
`status` und dem Git-Vergleich gegen den Commit, aus dem der Worker
diese Seite zuletzt gebaut hat.

| `status` | gegen gebaut | Anzeige |
|---|---|---|
| `draft` | gleich | **Entwurf** — noch nie übergeben |
| `draft` | abweichend | **in Arbeit** — gebaut ist die alte Fassung |
| `ready` | abweichend | **übergeben** — wartet auf den Worker |
| `ready` | gleich | **gebaut** |

## Eine gebaute Seite weiterentwickeln

`implemented` ist kein Wert, den man zurücknehmen muss — er steht
nirgends geschrieben. Darum gibt es zwei Wege, und du wählst je
Änderung:

**Kleine Änderung: `ready` stehen lassen.** Ein Satz unter „Regeln",
ein neues Feld, eine bessere Formulierung. Du committest, der Worker
sieht die Abweichung vom gebauten Stand und nimmt sie beim nächsten
Lauf. Kein Statuswechsel nötig.

**Größerer Umbau: auf `draft` setzen.** Wenn die Seite über mehrere
Sitzungen halbfertig ist, sperrst du sie. Dann steht sie auf „in
Arbeit": die laufende App hängt hinter dem Handbuch her, und das liegt
an dir. Fertig? Zurück auf `ready`, der Worker holt auf.

**Ein Edit setzt den Status NIE automatisch zurück.** Sonst bräuchte
jede Tippfehler-Korrektur einen Wechsel hin und zurück — und etwas
müsste in deine Datei schreiben. `draft` heißt „lass die Finger davon",
nicht „hier hat sich etwas geändert". Das Zweite weiß Git besser.

## Aufbau einer Seite

Feste Überschriften, immer dieselbe Reihenfolge. Daran hängen die
Erzeugung der Ansicht, die Prüfungen und die Tests — eine Seite mit
anderen Überschriften lässt sich nicht verarbeiten.

```markdown
---
title: Bestellen
status: draft
screens: [karte, drink-detail, bestellliste]
---

# Bestellen

Gäste wählen am Handy einen Drink und bestellen ihn an der Hausbar.

## So funktioniert es
## Regeln
## Angaben
## Beispiele
## Bewusst nicht
## Bildschirme
## Technisch        (optional)
```

### Obergrenzen

| Element | Grenze |
|---|---|
| `map.md` | 1 Seite, etwa 20 Fähigkeiten |
| Seite | 1 Bildschirm Text |
| So funktioniert es | höchstens 5 Punkte |
| Regeln | höchstens 7 |
| Angaben | etwa 15 Felder, Blöcke von höchstens 7 |
| Beispiele | 3 bis 5 |
| Bildschirme je Seite | etwa 6 |

Wird eine überschritten, schlägt der Skill eine Teilung vor.

## Was NICHT hierher gehört

- **Technik** — mit einer Ausnahme, siehe `## Technisch`
- **Aussehen im Detail** — das zeigen die Bildschirme unter `screens/`
- **Randfälle, die ein Nutzer nie bemerkt** — die entscheidet der
  Worker und legt sie offen
- **Geschichte** — Text wird ersetzt, frühere Fassungen stehen in Git

Die Probe für jeden Satz: *Würde ich es jemandem erklären, der die App
zum ersten Mal benutzt?*

## Der Abschnitt `## Technisch`

Optional, am Fuß der Seite. Hier stehen technische Vorgaben an den
Worker für **diese** Seite — damit dafür kein eigenes
Architekturdokument nötig ist.

```markdown
## Technisch
- Bestellungen als eigene Tabelle, nicht als JSON-Feld am Event.
- Live-Aktualisierung per Polling, kein WebSocket.
```

Er ist ausdrücklich **keine** Nutzerbeschreibung und besteht die Probe
oben nicht — darum steht er abgesetzt am Ende und wird in der Ansicht
kleiner und grau dargestellt. Das Handbuch bleibt beim Lesen ein
Nutzerhandbuch.

Was die ganze App betrifft, gehört weiter in `delivery/stack.md`.

## Zuschnitt der Seiten

Eine Seite gehört zu einem **Ziel des Nutzers**, nicht zu einem
Bildschirm.

| Situation | Lösung |
|---|---|
| Mehrere Bildschirme, ein Ziel | eine Seite, die Bildschirme als Ablauf |
| Dialog, Bestätigung, Fehlermeldung | keine eigene Seite, Zustand eines Bildschirms |
| Maske mit vielen Feldern | eine Seite, Angaben in benannten Blöcken |
| Knopf führt zu etwas mit eigenem Ziel | eigene Seite, verlinkt |
| Derselbe Bildschirm von mehreren Stellen | eigene Seite als Baustein |
| Seite sprengt die Obergrenzen | Gruppe mit Übersichtsseite und Unterseiten |

Jeder Bildschirm hat genau **eine** Heimatseite. Andere Seiten dürfen
auf ihn verweisen.

## Simulationen und Spiele

Beschreibt eine Seite ein Regelkapitel statt einer Fähigkeit, kommen
zwei Abschnitte dazu:

- `## Immer gilt` — Sätze, die nie verletzt werden dürfen. Der Worker
  prüft sie in jedem Durchlauf.
- `## Szenario` — ein wiederholbarer Durchlauf mit festem Startzustand.
  Geprüft wird, ob er fehlerfrei läuft und alle Sätze unter
  `## Immer gilt` hält — nicht, was inhaltlich entsteht.
