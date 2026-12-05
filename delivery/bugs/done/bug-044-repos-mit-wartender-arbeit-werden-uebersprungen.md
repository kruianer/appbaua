---
id: bug-044
app: appbaua
priority: high
created: 2026-12-05
---

# Observed

Drei Repos haben seit Wochen ein Requirement in `ready/`, das der
Worker nie holt — während er in denselben Repos andere Aufgaben
erfolgreich erledigt:

| Repo | wartet in ready/ | letzter Requirements-Lauf |
|---|---|---|
| Knipsa | req-052-weiteres-geraet-per-qr-code.md | 07.11., erfolgreich |
| Uftischa | req-052-probelauf-laeuft-von-selbst.md | vor dem 16.11. |
| LivingGardenKeeper | req-001-auslegung-v1-mechanik.md | keiner |

Alle drei sind aktiv, haben kein Wochenbudget eingetragen, nichts in
`in-progress/` und nichts, was den Stillstand in `failed/` erklärt.

Am 16.11. schlug dort ein Lauf mit einem DNS-Ausfall fehl
(`Could not resolve host: github.com`). Das war aber eine
vorübergehende Störung: Code-Review lief in Knipsa am 01.12.
erfolgreich, Ideen am 03.12. — das Klonen funktioniert also wieder.
Seitdem wurde trotzdem kein einziger Requirements-Lauf mehr versucht.

Besonders tückisch: Der Verlauf schreibt keinen Fehler mehr, weil es
keinen Versuch mehr gibt. Der Stillstand sieht aus wie Leerlauf.

Aufgefallen ist es nur beiläufig, bei der Frage, warum parallele Läufe
(req-061) nichts bewirken — es gab kein zweites Repo mit Arbeit, obwohl
drei welche hatten.

# Expected

Liegt in einem aktiven Repo ein Requirement oder ein Bug in `ready/`,
nimmt der Worker es sich beim nächsten Durchgang vor. Kann er es nicht
bearbeiten, steht der Grund im Verlauf — ein Arbeitspaket verschwindet
nicht lautlos aus seiner Aufmerksamkeit.

# Steps

1. Knipsa in appbaua ansehen: `delivery/requirements/ready/` enthält
   req-052-weiteres-geraet-per-qr-code.md
2. Verlauf nach Knipsa / Requirements filtern
3. Letzter Eintrag ist vom 07.11. — seitdem nur Ideen, Security und
   Code-Review, obwohl das Requirement die ganze Zeit wartet

# Ursache (Analyse 2026-12-05)

Die drei Pakete wurden **nicht** übersehen — der Worker hat sie alle
abgearbeitet; auf `dev` liegen sie in `done/`:

| Repo | Paket | auf dev abgearbeitet |
|---|---|---|
| Uftischa | req-052-probelauf-laeuft-von-selbst.md | 25.09. |
| LivingGardenKeeper | req-001-auslegung-v1-mechanik.md | 13.10. |
| Knipsa | req-052-weiteres-geraet-per-qr-code.md | 07.11. (= der "letzte Requirements-Lauf") |

In `ready/` stehen sie nur noch auf `main` (dem Standard-Branch, den
GitHub zeigt), weil `main` seither nicht befördert wurde. Der Worker
liest `ready/` auf dem Arbeits-Branch aus der devops.md des Repos (hier
`dev`). Dort war `ready/` leer, deshalb gab es keinen Versuch und keinen
Fehler. Der DNS-Ausfall vom 16.11. hat damit nichts zu tun.

Eine echte Lücke steckte trotzdem dahinter: Der Betreiber legt
Requirements auch direkt auf `main` ab (Knipsa, LivingGardenKeeper).
Das ging bisher gut, weil `dev` gerade auf `main` stand. Ist `dev`
voraus, sieht der Worker so ein Paket nie und schreibt dazu nichts.

# Fix

Findet der Bugs- oder Requirements-Schritt `ready/` auf dem
Arbeits-Branch leer, schaut er in `ready/` des Standard-Branches nach.
Ein Paket, das der Arbeits-Branch in keinem Ordner kennt (weder ready/
noch in-progress/, done/, failed/ oder draft/), steht als Fehler im
Verlauf ("Paket nur auf dem Standard-Branch …"), höchstens einmal pro Tag
je Repo und Aufgabe. Erledigte Pakete, die auf `main` nur auf die
Beförderung warten, bleiben still. Ein Fehler bei diesem Nachsehen
macht den Schritt nie rot.

Angenommen: Das Paket wird **nicht** selbst nach `dev` übernommen. Ob
ein Paket auf `main` gilt, entscheidet der Betreiber (sicher vor schnell).
