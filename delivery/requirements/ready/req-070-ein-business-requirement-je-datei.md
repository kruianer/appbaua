---
id: req-070
title: Ein Business Requirement je Datei, mit Postfächern wie die Requirements
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-10
changes: req-060
---

# Ziel (Warum)

Heute liegen alle Business Requirements einer App in einem Sammeldokument
— bei Ischenka 205 Anforderungen in einer Datei von 76 KB. Was davon
schon verarbeitet ist, liest der Worker **indirekt** ab: aus dem
Frontmatter der erzeugten Entwürfe, über das Paar (Dateiname, Kennung).

Das ist am 06.12. gescheitert. Als 59 Entwürfe bei einem fehlgeschlagenen
Push verlorengingen (bug-050), verlor der Worker damit auch seinen
Fortschritt. Er bearbeitete dieselben Business Requirements erneut —
viermal „Drinks im laufenden Event hinzufügen" unter vier verschiedenen
Requirement-Nummern, von denen nur eine überlebte. Die Zahl „noch offen"
kroch in sieben Stunden von 140 auf 128, statt in Zehnerschritten zu
fallen.

Der Grund: Der Stand lebte in den Entwürfen, nicht bei den Business
Requirements selbst.

Dazu kommt der Alltag: Ein einzelnes Business Requirement zu ändern
heißt heute, eine 76-KB-Datei anzufassen. Git zeigt dann einen Diff
mitten im Dokument, statt zu sagen, welche Anforderung sich geändert hat.

# Funktion (Was)

Jedes Business Requirement ist eine eigene Datei. Ihr Ordner sagt, wie
weit die Verarbeitung ist — dieselben Postfächer wie bei den
Requirements:

| Ordner | Bedeutung |
|---|---|
| `draft/` | noch nicht fertig geschrieben; der Worker rührt es nicht an |
| `ready/` | fertig; der Worker soll daraus einen Requirement-Entwurf machen |
| `in-progress/` | wird gerade verarbeitet |
| `done/` | ein Requirement-Entwurf ist daraus entstanden |
| `failed/` | die Verarbeitung ist gescheitert; der Grund steht im Verlauf |

Der Fortschritt ist damit der Ordner, nicht mehr eine Ableitung aus den
Entwürfen. Geht ein Entwurf verloren, bleibt das Business Requirement
dort stehen, wo es war.

Der Skill `capture-business-requirements` legt einzelne Dateien an statt
eines Sammeldokuments und kann ein vorhandenes Sammeldokument einmalig
aufteilen.

# Abnahmekriterien

- [ ] Gegeben `delivery/business-requirements/ready/` enthält acht
      Business-Requirement-Dateien, wenn der Worker den Task
      „Business Requirements" ausführt, dann entsteht je Datei ein
      Requirement-Entwurf in `delivery/requirements/draft/`, und jede
      verarbeitete Datei liegt danach in `done/`.

- [ ] Gegeben eine Datei liegt in `draft/`, wenn der Worker läuft, dann
      bleibt sie unberührt und es entsteht kein Entwurf daraus.

- [ ] Gegeben eine Datei in `ready/`, deren Verarbeitung scheitert, wenn
      der Lauf endet, dann liegt sie in `failed/` und der Verlauf nennt
      den Grund.

- [ ] Gegeben der Lauf wird mitten in der Verarbeitung abgebrochen, wenn
      der nächste Lauf beginnt, dann findet er die Datei in
      `in-progress/` oder `ready/` und verarbeitet sie — sie ist NICHT
      verloren und wird NICHT doppelt verarbeitet.

- [ ] Gegeben ein Entwurf wird nachträglich gelöscht, wenn der Worker
      erneut läuft, dann bleibt das zugehörige Business Requirement in
      `done/` und wird NICHT erneut verarbeitet.

- [ ] Gegeben ein Sammeldokument liegt wie bisher direkt in
      `delivery/business-requirements/`, wenn der Worker läuft, dann
      verarbeitet er es weiterhin wie bisher (req-060) — bestehende
      Projekte brechen nicht.

- [ ] Gegeben ich rufe `capture-business-requirements` für eine neue App
      auf, wenn ich ein Business Requirement beschrieben habe, dann legt
      der Skill genau eine Datei in `ready/` ab, mit Kennung im
      Dateinamen und im Frontmatter.

- [ ] Gegeben Ischenkas Sammeldokument mit 205 Anforderungen, wenn ich
      den Skill zum Aufteilen auffordere, dann entsteht je Anforderung
      eine Datei; die bereits verarbeiteten liegen in `done/`, die
      offenen in `ready/`, und das Sammeldokument ist danach entfernt.

- [ ] Gegeben dasselbe Aufteilen, wenn es fertig ist, dann ist die Zahl
      der Dateien in `done/` plus `ready/` gleich der Zahl der
      Anforderungen im früheren Dokument — keine ist verlorengegangen
      und keine doppelt.

- [ ] Gegeben eine aufgeteilte Datei, wenn ich sie öffne, dann enthält
      sie den unveränderten Text der Anforderung aus dem Dokument —
      nicht eine Zusammenfassung und nichts Hinzuerfundenes.

# Nebenbedingungen

- Die Kennung eines Business Requirements (z.B. `EVT-09`) bleibt
  unverändert: Sie steht in den bereits erzeugten Requirement-Entwürfen
  im Feld `business_requirement` und ist die Brücke zum Bestehenden.
- Das Tempo bleibt wie in req-065 eingestellt (Läufe pro Woche und pro
  Tag), und ein Lauf verarbeitet weiter höchstens zehn Anforderungen.
- `delivery/business-requirements/README.md` beschreibt danach beide
  Formen und reist weiter beim Umstellen eines Repos mit (req-064).
- Der Ordner `schon-gebaut/` behält seinen Zweck für Notizen zu
  Fähigkeiten, die es schon gibt.

# Nicht im Umfang

- Der Status „ist in der App gebaut". Der Ordner sagt den
  **Verarbeitungsstand**, nicht den Lieferstand. Ob eine Fähigkeit
  läuft, bleibt wie heute an den Requirements ablesbar.
- Der Planner, Abhängigkeiten zwischen Business Requirements und
  Release-Pakete (Zielbild Stufe 1). Dieses Paket legt nur die Ablage.
- Status-Dateien je Requirement (`delivery/status/`).
- Das Sammeldokument-Format abschaffen. Es bleibt lesbar, damit Landhus
  und andere laufende Projekte weiterarbeiten.
- Die Übersichten pro Bereich und Tag aus dem Zielbild.
