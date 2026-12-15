---
id: bug-057
app: appbaua
priority: normal
created: 2026-12-13
---

# Observed

Der Worker trägt eine Handbuchseite in `delivery/guide-built.json` als
gebaut ein, sobald er aus ihr Requirements erzeugt hat — nicht, wenn
diese Requirements umgesetzt sind. Die Handbuch-Website zeigt die Seite
danach als „gebaut“, obwohl die Fähigkeit in der App noch fehlt.

Gefunden in ischenka: Die Seite `guide/stammlisten/page.md` steht mit
`"built": "7468847a…"` in `delivery/guide-built.json` und erscheint im
Handbuch als „gebaut“. Von den fünf Requirements daraus waren aber erst
req-016 und req-017 abgearbeitet; req-018 (Umbenennen und Löschen),
req-019 und req-020 lagen noch in `delivery/requirements/ready/`. Der
Betreiber sah auf dev nur einen Teil der Stammlisten und hielt die Seite
laut Handbuch für fertig.

# Expected

„gebaut“ bedeutet laut `guide/README.md`: Der Worker hat die Seite in
diesem Stand umgesetzt. Der Eintrag in `delivery/guide-built.json` wird
erst geschrieben (oder auf den neuen Commit gesetzt), wenn alle aus
diesem Seitenstand erzeugten Requirements abgearbeitet sind. Solange noch
welche offen sind, bleibt der alte Eintrag stehen bzw. fehlt, und die
Seite zeigt „übergeben“.

Format des Eintrags bleibt `{"<kapitel>": {"built": "<sha>"}}`; der
Handbuch-Generator in ischenka liest das so.
