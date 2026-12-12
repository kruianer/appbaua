---
id: req-077
title: Eine freigegebene Handbuchseite wird autonom zu Requirements
app: appbaua
area: Worker-Ausführung
priority: high
created: 2026-12-12
---

# Ziel (Warum)

Ich will mich auf zwei Dinge beschränken: das Handbuch schreiben und das
Ergebnis ansehen. Dazwischen soll der Worker arbeiten, ohne dass ich
jedes Requirement einzeln formuliere und freigebe.

Meine Freigabe passiert ab jetzt an der Handbuchseite: Setze ich sie auf
`ready`, habe ich Text und Attrappen geprüft und übergebe die ganze
Fähigkeit. Was daraus für Requirements entstehen, entscheidet der Worker
selbst. Dass er dabei etwas falsch verstehen kann, nehme ich in Kauf —
das Handbuch wird mit der Zeit genauer.

# Funktion (Was)

Ein neuer Task-Typ "Handbuch" liest `guide/` eines Repos und sucht eine
Seite, die auf `ready` steht und vom Stand abweicht, aus dem er sie
zuletzt gebaut hat. Er nimmt je Lauf eine Seite und läuft wieder,
solange Seiten warten.

Aus der Seite macht er Requirements: je Punkt unter
`## So funktioniert es` eines. Eine Regel oder Angabe, die mehrere
Punkte betrifft, steht in JEDEM dieser Requirements — sie wird nicht
einem zugeordnet und den anderen vorenthalten. Jedes Requirement trägt
`guide: <kapitel>` im Frontmatter und geht direkt nach
`delivery/requirements/ready/` — ohne Zwischenstufe.

Ist die Seite schon gebaut und nur geändert, schreibt er nur für den
Unterschied zur alten Fassung Requirements.

Danach merkt er sich, aus welchem Stand er diese Seite gebaut hat. In
die Dateien des Betreibers schreibt er nichts.

Entsteht kein Requirement — alles schon gebaut, oder die Seite
widerspricht der Vision —, steht der Grund im Verlauf.

# Abnahmekriterien

- [x] Gegeben `guide/bestellen/page.md` steht auf `status: ready` mit
      drei Punkten unter `## So funktioniert es` und wurde noch nie
      gebaut, wenn der Handbuch-Lauf durch ist, dann liegen drei neue
      .md in `delivery/requirements/ready/`.

- [x] Gegeben dasselbe, wenn ich eine der drei Dateien öffne, dann steht
      `guide: bestellen` in ihrem Frontmatter.

- [x] Gegeben dasselbe und die höchste Nummer im Repo ist req-040, wenn
      der Lauf durch ist, dann heißen die drei Dateien req-041, req-042
      und req-043.

- [x] Gegeben dasselbe, wenn ich eine der drei Dateien öffne, dann hat
      sie dieselben Abschnitte wie ein von Hand geschriebenes
      Requirement, darunter mindestens ein Abnahmekriterium der Form
      "dann passiert NICHT".

- [x] Gegeben `guide/lager/page.md` hat die Regel „Keine Restmenge
      wird kleiner als 0" und zwei Punkte unter `## So funktioniert es`
      betreffen Restmengen, wenn der Lauf durch ist, dann steht diese
      Regel in BEIDEN zugehörigen Requirements.

- [x] Gegeben `guide/lager/page.md` hat fünf Einträge unter
      `## Beispiele`, wenn der Lauf durch ist, dann ist jedes Beispiel
      in einem Requirement als Abnahmekriterium mit seinen konkreten
      Werten wiederzufinden.

- [x] Gegeben `guide/lager/page.md` sagt unter `## Bewusst nicht`
      „Kein Scannen von Barcodes", wenn der Lauf durch ist, dann steht
      dieser Satz im Out-of-Scope-Abschnitt mindestens eines
      Requirements der Seite.

- [x] Gegeben `guide/bestellen/page.md` hat einen Abschnitt
      `## Technisch` mit dem Satz "Bestellungen als eigene Tabelle",
      wenn der Lauf durch ist, dann steht dieser Satz in den Constraints
      JEDES der drei Requirements.

- [x] Gegeben `guide/bestellen/screens/karte.html` existiert, wenn der
      Lauf durch ist, dann nennt mindestens ein Requirement diese Datei
      und sagt, dass ihr eng zu folgen ist.

- [x] Gegeben `guide/regeln/page.md` hat einen Abschnitt
      `## Immer gilt` mit zwei Sätzen, wenn der Lauf durch ist, dann
      steht jeder der beiden Sätze als Abnahmekriterium der Form "dann
      passiert NICHT" in einem Requirement.

- [x] Gegeben `guide/bestellen/page.md` wurde gebaut und ich ergänze
      einen Satz unter `## Regeln`, wenn der nächste Handbuch-Lauf durch
      ist, dann entsteht genau EIN Requirement, und es beschreibt diesen
      Satz.

- [x] Gegeben `guide/bestellen/page.md` wurde gebaut und ich ändere
      nichts, wenn der Handbuch-Lauf läuft, dann entsteht KEIN
      Requirement und der Verlauf sagt, dass die Seite dem gebauten
      Stand entspricht.

- [x] Gegeben `guide/lager/page.md` steht auf `status: draft`, wenn der
      Handbuch-Lauf läuft, dann entsteht KEIN Requirement für diese
      Seite.

- [x] Gegeben `guide/bestellen/page.md` steht auf `ready` und
      widerspricht einem Prinzip aus `delivery/vision.md`, wenn der Lauf
      durch ist, dann entsteht KEIN Requirement und der Verlauf nennt
      das Prinzip.

- [ ] Gegeben zwei Seiten stehen auf `ready` und weichen ab, wenn ein
      Handbuch-Lauf durch ist, dann hat er genau EINE davon bearbeitet.

- [ ] Gegeben dasselbe, wenn der Durchgang weiterläuft, dann bearbeitet
      ein weiterer Handbuch-Lauf desselben Repos am selben Tag die
      zweite Seite.

- [x] Gegeben der Task-Typ "Handbuch" erscheint zum ersten Mal in der
      Liste, wenn ich die Tasks-Seite öffne, dann ist er ausgeschaltet.

- [x] Gegeben ein Repo hat keinen Ordner `guide/`, wenn der
      Handbuch-Lauf läuft, dann entsteht KEIN Requirement und der Lauf
      gilt NICHT als fehlgeschlagen.

- [x] Gegeben `guide/bestellen/page.md` steht auf `ready` und der Lauf
      hat die Requirements geschrieben, wenn ich die Datei danach
      ansehe, dann ist sie unverändert — `status` steht weiter auf
      `ready`.

# Constraints

- **Der Status der Seite gehört dem Betreiber.** Der Worker liest
  `guide/` und schreibt nie hinein (`CLAUDE.md`, `guide/README.md`).
  Dass eine Seite gebaut ist, muss er sich darum außerhalb der Datei
  merken.

- **Die Form der Requirements ist die, die der Requirements-Lauf
  erwartet** — dieselben Abschnitte wie bei einer von Hand
  geschriebenen Datei, inklusive mindestens einem Negativ-Kriterium.
  Weicht sie ab, kann der Lauf sie nicht verarbeiten.

- **Je Repo läuft nur ein Lauf gleichzeitig, aber mehrere Repos
  parallel** (`max_parallel`). Die Nummernvergabe geht je Repo von der
  höchsten vorhandenen Nummer aus; zwischen Repos darf nichts
  vermischt werden.

- **Eine volle Seite ergibt bis zu fünf Requirements.**
  `guide/README.md` erlaubt höchstens 5 Punkte unter
  `## So funktioniert es`, 7 Regeln und etwa 15 Angaben. Gemessen an
  Ischenkas acht Kapiteln am 12.12.2026 ist das der Normalfall, nicht
  die Ausnahme — die Regeln dort sind echte Logik (Abbuch-Reihenfolge,
  Einheitenumrechnung, Rollenrechte), nicht Erläuterung.

- Die Zuordnung `guide: <kapitel>` muss die .md durch `ready/`,
  `in-progress/`, `done/` und `failed/` begleiten — req-074 liest sie
  später für den Sammel-Deploy.

# Out of Scope

- **Der Sammel-Deploy je Seite.** Das ist req-074. Bis dahin arbeitet
  der Requirements-Lauf die entstandenen Requirements einzeln ab und
  deployt jedes für sich. Das Feld `guide:` steht schon drin und wird
  dann genutzt.

- **Der Nachweis je Seite.** Das ist req-075.

- **Die Ansicht der vier Zustände** (Entwurf / in Arbeit / übergeben /
  gebaut) aus `guide/README.md`. Dieses Paket merkt sich den gebauten
  Stand; ihn anzuzeigen ist eine eigene Arbeit.

- **Das Handbuch als Website** (`publish-guide`, `guide.<domain>`).

- **Attrappen oder Handbuchseiten schreiben.** Das tue ich mit
  `write-guide` und `write-mockup`; der Worker liest nur.

- Prod. Die Promotion bleibt das Human-Gate aus `delivery/devops.md`.
