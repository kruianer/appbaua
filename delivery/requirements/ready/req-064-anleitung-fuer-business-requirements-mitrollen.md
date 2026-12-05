---
id: req-064
title: Die Anleitung für Business-Requirements-Dokumente kommt in jedes Repo
app: appbaua
area: Worker-Steuerung
priority: normal
created: 2026-12-05
changes: req-012
---

# Goal (Why)

Stelle ich ein Repo auf den appbaua-Standard um, entsteht dort seit
req-060 ein Ordner für Business-Requirements-Dokumente — aber leer. Wie
ein Dokument aussehen muss, damit der Worker es liest, steht nur in
appbaua. In Knipsa oder Wegfara finde ich einen Ordner ohne Hinweis und
müsste das Format erraten.

# Function (What)

Beim Umstellen eines Repos auf den appbaua-Standard kommt die Anleitung
für Business-Requirements-Dokumente mit — so wie die Skills schon
mitkommen.

Hat das Ziel-Repo die Anleitung bereits, wird sie durch die aktuelle
ersetzt. Das Format ist in allen Repos dasselbe; eine abweichende
Fassung wäre veraltet, nicht gewollt.

Die übrigen Anweisungsdateien der Delivery-Struktur bleiben davon
unberührt: Sie beschreiben, was für genau dieses Repo gilt, und
gehören weiterhin dem Repo.

Ob ein Repo Business Requirements verarbeitet, entscheidet allein,
ob dort ein Dokument liegt — einen Schalter dafür gibt es nicht und
soll es nicht geben. Der leere Ordner bleibt wirkungslos, bis ich ein
Dokument hineinlege.

# Acceptance Criteria

- [ ] Given ich stelle das Repo "Knipsa" auf den appbaua-Standard um,
      when ich danach ins Repo sehe, then liegt dort die Anleitung für
      Business-Requirements-Dokumente.
- [ ] Given ich lese die Anleitung in Knipsa, when ich sie mit der in
      appbaua vergleiche, then ist es derselbe Inhalt.
- [ ] Given Knipsa hat eine ältere Fassung der Anleitung, when ich das
      Repo erneut umstelle, then steht dort danach die aktuelle.
- [ ] Given ich stelle ein Repo um, when ich danach die
      Anweisungsdateien der Delivery-Struktur ansehe (etwa die zu
      Deploy, Technik oder Vision), then sind sie unverändert.
- [ ] Given ein Repo hat noch keine solche Anweisungsdatei, when ich es
      umstelle, then entsteht dort KEINE.
- [ ] Given ich stelle ein Repo um und lege KEIN Dokument in den
      Ordner, when der Worker das Repo danach mehrfach an die Reihe
      nimmt, then entsteht dort KEIN Entwurf und KEIN Fehlereintrag.
- [ ] Given ich stelle ein Repo um, in dem schon ein
      Business-Requirements-Dokument liegt, when ich danach ins Repo
      sehe, then ist dieses Dokument unverändert vorhanden.
- [ ] Given ich stelle dasselbe Repo zweimal hintereinander um, when
      ich nach dem zweiten Mal ins Repo sehe, then hat sich gegenüber
      dem ersten Mal nichts geändert.
- [ ] Given das Umstellen schlägt mitten im Vorgang fehl, when ich ins
      Ziel-Repo sehe, then ist dort NICHTS verändert.

# Constraints

- Die Anleitung ist die einzige Datei unter der Delivery-Struktur, die
  mitgerollt wird. Die Regel, dass von dort nur Ordner entstehen und
  keine Dateien (req-012), bleibt für alles andere gültig — sie
  verhindert, dass appbaua-eigene Vorgaben in fremde Repos sickern.
- Die Anleitung beschreibt ein Format, das in allen Repos gleich ist,
  kein repo-eigenes SOLL. Nur deshalb darf sie überschrieben werden.
- Das Umstellen bleibt wiederholbar, ohne etwas zu zerstören, und ein
  fehlgeschlagener Lauf lässt das Ziel-Repo unangetastet (req-012).

# Out of Scope

- Ein Schalter je Repo für diesen Task. Das Dokument im Ordner IST
  der Schalter (req-060); ein zweiter wäre eine Einstellung, die
  nichts entscheidet.
- Weitere Dateien aus der Delivery-Struktur mitrollen.
- Ein Business-Requirements-Dokument für ein anderes Repo schreiben.
- Die Anleitung je Repo anpassbar machen.
- Eine Übersicht in appbaua, welches Repo welche Fassung hat.

# Herkunft

Eigener Wunsch des Betreibers (05.12.2026): Nachtrag zu req-060, nachdem
sich zeigte, dass der Ordner beim Umstellen mitreist (req-012 liest die
Struktur zur Laufzeit), die Anleitung darin aber nicht.
