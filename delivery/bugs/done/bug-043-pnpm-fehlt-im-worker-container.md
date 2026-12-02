---
id: bug-043
app: appbaua
priority: high
created: 2026-12-02
---

# Observed

Zwei Repos können seit Wochen nicht geprüft werden, weil `pnpm` im
Worker-Container fehlt. Im Verlauf steht bei jedem Lauf:

```
Tests nicht ausführbar — ungeprüft: pnpm install: Error: spawn pnpm ENOENT
```

Gemessen über 90 Tage: **298 Läufe** mit diesem Vermerk, davon

| Repo | Läufe |
|---|---|
| Mitdenka | 57 (in 30 Tagen) |
| Knipsa | 6 (in 30 Tagen) |

Seit mindestens dem 7. November, täglich wiederkehrend. Bisher lief
jedes dieser Pakete trotzdem durch und wurde ausgeliefert.

# Expected

`pnpm` ist im Worker-Container vorhanden, und die Prüfungen dieser
beiden Repos laufen.

# Steps

1. Verlauf ansehen, nach "Tests nicht ausführbar" suchen.
2. Jeder Mitdenka- und Knipsa-Lauf trägt diesen Vermerk.

# Hinweis zur Ursache

`Dockerfile.worker` installiert heute, was gewachsen ist: bash, git,
node, npm, python3, make, gcc, perl und weiteres (aus bug-016 und
bug-024). `pnpm` war nie dabei, weil zum Zeitpunkt der letzten
Erweiterung kein betreutes Repo es verlangte.

Betroffen sind genau die Repos, die `pnpm` in ihren Befehlen führen —
geprüft am 02.12.:

```
Mitdenka    pnpm install · pnpm build · pnpm test
Knipsa      pnpm
übrige      npm ci / npm install
```

**Warum das jetzt dringend wird:** req-052 nimmt die Entscheidung aus
req-025 zurück — „nicht prüfbar" lässt künftig nichts mehr durch. Ab
dann werden diese beiden Repos übersprungen statt ungeprüft
ausgeliefert. Das ist richtig, heißt aber: Ohne `pnpm` arbeitet der
Worker dort gar nicht mehr.

Richtung für den Fix — bitte selbst abwägen:

`pnpm` in `Dockerfile.worker` aufnehmen. Zu bedenken: Node bringt seit
einiger Zeit `corepack` mit, über das sich `pnpm` ohne eigenes Paket
bereitstellen lässt. Welcher Weg hier trägt, hängt von der
Node-Fassung im Image ab — das gehört geprüft, nicht angenommen.

Zweitens: Die Repos nennen keine Fassung. Ob eine feste Fassung
nötig ist oder die jeweils aktuelle genügt, entscheidet sich daran, ob
die Repos eine `packageManager`-Angabe in ihrer `package.json` führen.

# Out of Scope

- Die Prüfung, ob der Worker die nötigen Werkzeuge hat (req-052) und
  die Prüfung des Abbilds vor dem Ausrollen (req-054). Beide machen
  solche Lücken künftig sichtbar; dieser Bug schließt die eine, die
  heute offen ist.
- Andere Werkzeuge, die heute fehlen (`docker`, `psql`, `curl`, `jq`,
  `rg`). Sie werden von keinem Repo in seinen Befehlen verlangt und
  sind Gegenstand von req-055.
