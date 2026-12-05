---
titel: "Kriterien-Anker — welcher Test hält welches abgenommene Versprechen?"
datum: 2026-12-03
---

## Problem/Nutzen

Seit req-036 arbeitet der Worker ein Requirement Kriterium für Kriterium
ab: „Setze das nächste noch offene Kriterium um, samt Tests", dann
„Hake das Kriterium ab ([ ] wird zu [x])" (`fileTaskPrompt` in
`lib/claude-runner.ts`, Parser in `lib/acceptance-criteria.ts`). Das
Häkchen ist danach das Einzige, was bleibt. **Welcher Test dieses
Kriterium absichert, steht nirgends.** Die Verbindung existiert nur in
dem einen Moment, in dem der Worker beides gleichzeitig im Kopf hat.

Dass die Verbindung gewollt ist, zeigt der Code selbst: 90 der 99
Testdateien nennen in Kommentaren oder `describe`-Titeln eine req-Nummer
(53 verschiedene), etwa `describe("docker-compose.yml — Telegram
(req-033)")`. Das ist eine Rückverfolgung von Hand, ohne Form — auf
Requirement-Ebene, nie auf Kriteriums-Ebene, und von nichts ausgewertet.

Daraus folgen drei blinde Flecken:

- **Ein abgehaktes Kriterium kann ohne Test sein.** Ob ein `[x]` durch
  einen Test getragen wird oder nur durch die Aussage des Workers, ist
  von außen nicht unterscheidbar. Bei der Abnahme vor dem Human-Gate
  weiß der Betreiber nicht, welche Kriterien er selbst gründlich prüfen
  muss und welche eine Suite bereits festhält.
- **Ein roter Test sagt nicht, welches Versprechen bricht.** Schlägt im
  Testgate (req-019/req-025) ein Test fehl, steht im Verlauf ein
  Testname. Dass dieser Test vor drei Monaten Kriterium 4 von req-023
  (Passkey-Anmeldung) abgesichert hat, das der Betreiber damals
  abgenommen hat, sieht niemand — auch nicht der Worker in
  `testFixPrompt`, der den Test gerade „reparieren" soll.
- **Ein gelöschter Test hinterlässt kein Loch.** Verschwindet ein Test
  bei einer Umbauarbeit, wird das abgenommene Kriterium still
  ungeschützt; das Häkchen in `done/` bleibt stehen.

Für die Ideen-Richtung trifft das zwei Schwerpunkte zugleich:
*Rock-solid* (bereits abgenommenes Verhalten bleibt nachweislich
abgesichert, auch über viele Nächte autonomer Änderungen) und
*Nachvollziehbarkeit* (zu jedem „fertig" ist sichtbar, worauf es sich
stützt).

Abgrenzung zu vorhandenen Ideen: Die *Testumfang-Wache* zählt, ob die
Suite insgesamt schrumpft; der *Schritt-Beleg* weist nach, dass das
Gate gelaufen ist; req-059 (Entwurf) verlangt den Nachweis im laufenden
Betrieb. Keine davon verbindet ein einzelnes Kriterium mit dem Test,
der es hält.

## Skizze

**1. Anker beim Abhaken setzen.** Der Etappen-Auftrag in
`fileTaskPrompt` bekommt einen Satz dazu: Beim Abhaken nennt der Worker
hinter dem Kriterium die Tests, die es absichern, in einer festen,
lesbaren Form, z.B.

```
- [x] Given … When … Then … <!-- tests: lib/auth-session.test.ts › "läuft nach 30 Tagen ab" -->
```

Kein Test möglich (rein visuell, nur manuell prüfbar)? Dann
`<!-- tests: keiner — manuell: <kurzer Grund> -->`. Das ist die
Vision-Regel „beste Annahme treffen UND sichtbar dokumentieren",
angewandt auf das Häkchen. Der Anker liegt in der .md, wird
mitcommittet und ist ohne App lesbar — dieselbe Begründung, mit der
req-036 die Häkchen als Gedächtnis gewählt hat. Kein neues Datenmodell.

**2. Anker prüfen, statt ihm zu glauben.** `lib/acceptance-criteria.ts`
liest die Anker mit aus. Ein kleiner Prüfschritt im Testgate gleicht ab:
Gibt es die genannte Testdatei und den Testnamen noch (Abgleich gegen
die Testliste des Runners, z.B. `vitest list`)? Ein Anker auf einen
verschwundenen Test wird im Verlauf als „Kriterium req-023/4 hat seinen
Test verloren" gemeldet — als Hinweis, nicht als Gate-Blockade, damit
nichts nachts unbegründet hängen bleibt.

**3. Roter Test → gebrochenes Versprechen benennen.** Schlägt ein Test
fehl, der an einem Kriterium in `done/` hängt, schreibt der Verlauf
nicht nur den Testnamen, sondern: „bricht req-023, Kriterium 4
(abgenommen)". Derselbe Hinweis geht in `testFixPrompt`, damit der
Worker weiß, dass er hier abgenommenes Verhalten berührt und den Test
nicht an die neue Implementierung anpassen darf, ohne das zu begründen.

**4. Kriterien-Landkarte als Ansicht.** In der aufklappbaren Repo-Zeile
(req-030) eine kompakte Matrix: je Requirement in `done/` eine Zeile,
je Kriterium ein Kästchen — grün (Test vorhanden), grau (bewusst
manuell, mit Grund), gelb (kein Anker, Altbestand), rot (Test
verschwunden oder zuletzt fehlgeschlagen). Ein Blick zeigt, wo das
abgenommene Verhalten eines Repos auf Tests steht und wo nur auf
Vertrauen. Klick auf ein Kästchen zeigt Kriteriumstext und Testnamen.

**Altbestand:** Bestehende `done/`-Requirements bleiben unangetastet
(gelb). Eine Nachpflege kann der Betreiber bei Bedarf als eigenes
Requirement beauftragen; der Worker leitet Anker nicht still aus den
req-Nummern in Kommentaren ab, weil das eine Zuordnung vortäuschen würde,
die nie jemand geprüft hat.

**Nicht enthalten:** keine Coverage-Messung, keine Pflicht, dass jedes
Kriterium einen Test haben muss, keine Änderung am Human-Gate — die
Landkarte liefert dem Betreiber dort nur mehr Grundlage.
