---
id: bug-055
app: appbaua
req: req-077
priority: high
created: 2026-12-13
---

# Beobachtet

Der erste echte Handbuch-Lauf ist fehlgeschlagen. Ischenkas Seite
`guide/ki/page.md` stand auf `ready`, der Worker hat daraus korrekt fünf
Requirements geschrieben — und die Prüfung hat alle fünf verworfen:

```
Handbuch ki: kein Requirement — Form stimmt nicht:
req-011-ki-bereich-in-den-einstellungen.md — kein Abnahmekriterium der Form "dann passiert NICHT";
req-012-openai-schluessel-speichern.md — kein Abnahmekriterium der Form "dann passiert NICHT";
req-013-verbindung-testen.md — … (alle fünf gleich)
(angehalten, bis sich die Seite ändert)
```

Kein Requirement ging nach `ready/`. Die Seite ist damit blockiert, bis
der Betreiber sie ändert.

# Erwartet

Die fünf Requirements gehen nach `ready/`, jedes mit einem
Abnahmekriterium der Form „dann passiert NICHT" — abgeleitet aus dem,
was auf der Seite ohnehin steht.

Der Betreiber soll dafür nichts ergänzen müssen: Eine Seite, die
`guide/README.md` erfüllt, muss reichen.

# Ursache

`applyPage` in `lib/guide.ts` repariert fünf Dinge selbst, wenn Claude
sie vergisst: Regeln, Beispiele, „Bewusst nicht", „Technisch" und
Attrappen. Das Negativ-Kriterium repariert es **nicht** — es gibt nur
`alwaysCriterion` für Sätze unter `## Immer gilt`, und den Abschnitt
haben nur Regelkapitel.

Die Prüfung in `lib/guide.ts:368` besteht aber auf dem Kriterium. Bei
einer Seite ohne `## Immer gilt` entsteht so eine Sackgasse: gefordert,
aber nirgends abgeleitet.

Die KI-Seite hätte reichlich Material geboten. Aus den Regeln:

- „Ohne gespeicherten Schlüssel sind beide Auswahlen und der Test
  gesperrt" → „dann erscheint NICHT die Liste der Modelle"
- „Die Auswahl Textmodell zeigt nur Modelle, die Text schreiben" →
  „dann erscheint NICHT `gpt-image-1` in der Auswahl Textmodell"
- „Der Schlüssel wird nach dem Speichern nie wieder ganz angezeigt" →
  „dann erscheint NICHT der vollständige Schlüssel"

Aus `## Bewusst nicht`: „Kein Probebild aus diesem Bereich" → „dann
erscheint NICHT ein Knopf, der ein Probebild erzeugt".

req-077 sagt dem Worker, dass ein Negativ-Kriterium da sein MUSS, aber
nicht, woraus er es gewinnt. Diese Lücke ist die Ursache.

# Lösung

`applyPage` ergänzt ein Negativ-Kriterium, wenn ein Requirement keines
hat — in dieser Reihenfolge:

1. Aus einer Regel, die dieses Requirement betrifft und eine Grenze
   beschreibt (gesperrt, nur, nie, kein, nicht).
2. Sonst aus einem Satz unter `## Bewusst nicht`.
3. Sonst aus `## Immer gilt`, wie bisher.

Die Pflicht bleibt bestehen: Sie ist die einzige Prüfung, die den
Worker am Überbauen hindert. Nur die Sackgasse verschwindet.

# Nachprüfen

Nach dem Fix muss `guide/ki/page.md` in Ischenka durchlaufen, ohne dass
der Betreiber die Seite ändert.

**Der Vermerk blockiert das.** In Ischenkas `delivery/guide-built.json`
steht (Commit `3061ae9`):

```json
{ "ki": { "stopped": { "commit": "0c4955d…", "reason": "Form stimmt nicht: …" } } }
```

Der Vermerk hängt am Stand der Seite. Weil die Seite sich nicht ändert,
nimmt der Worker sie auch nach dem Fix nicht erneut — richtig gedacht
(sonst schriebe er bei jedem Durchgang dieselben fünf und verwürfe sie),
aber hier im Weg.

Darum gehört zum Fix: Ein `stopped`-Vermerk, dessen Grund die neue
Fassung nicht mehr hervorbringen würde, darf nicht ewig halten. Der
Worker löst ihn, wenn sich seine eigene Fassung geändert hat — nicht nur,
wenn sich die Seite ändert. Ohne das muss der Betreiber eine Seite
anfassen, obwohl sie fehlerfrei ist.
