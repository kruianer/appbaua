---
id: bug-045
app: appbaua
req: req-059
priority: high
created: 2026-12-05
---

# Observed

Seit req-059 (Laufzeitnachweis in dev) scheitert jedes Requirement, das
Oberfläche beschreibt — der Worker kann sie in dev nicht ansehen, weil
er sich nicht anmelden kann.

Sein eigenes Protokoll zu req-066:

> Anmeldung: nicht möglich (nur Passkey, keiner für diesen Lauf).
> `/` leitet auf `/login`, `/api/repos` antwortet mit 401.
> Einstellungen als eigene Zeilen auf dem iPhone, nichts abgeschnitten,
> kein seitliches Rollen: **nicht geprüft, Seite nur nach Anmeldung
> erreichbar.**
> Zwei Einstellungen nebeneinander auf dem iPad: **nicht geprüft, aus
> demselben Grund.**

Der Code war vollständig gebaut, 13 Tests prüften AC1 bis AC11 einzeln,
und der Text stand nachweislich im kompilierten dev-Stand. Trotzdem
landete req-066 in `failed/`, weil der Nachweis nicht zu führen war.

Das ist kein Einzelfall: **53 der 65 bisherigen Requirements beschreiben
Oberfläche.** Künftig scheitert jedes davon an derselben Stelle.

Passkeys sind an ein Gerät gebunden (req-023). Der Worker hat kein
Gerät. Was er heute über dev erfahren kann, ist die Erreichbarkeit
(`systemblick erreichbar <url>` → HTTP 200) — also ob die App
antwortet, nicht was sie zeigt.

Dieselbe Schwäche hat ein zweites Gesicht: Bei req-064 und req-065 lief
der Nachweis, bevor der Deploy fertig war. Der Worker schrieb ehrlich:
"Dass ef77799 läuft, schließe ich aus dem zeitlichen Ablauf; eine
Commit-Kennung stellt dev nicht bereit." Er kann also nicht feststellen,
WELCHER Stand in dev läuft.

# Expected

Beschreibt ein Requirement, was man in der App sieht, kann der Worker
das in dev prüfen — er kommt an die Seiten hinter der Anmeldung heran
und erfährt, ob der Stand läuft, den er gerade gebaut hat.

Was er dabei nicht prüfen kann, nennt er beim Namen; was er prüfen
konnte, belegt er. Ein Requirement, dessen Nachweis nur an fehlendem
Zugang scheitert, gilt nicht als fehlgeschlagen.

Der Zugang gilt ausschließlich für dev, nie für prod, und er öffnet die
App nicht für andere.

# Steps

1. Ein Requirement freigeben, dessen Kriterien eine Seite hinter der
   Anmeldung beschreiben (etwa req-066)
2. Der Worker baut es, die Tests sind grün
3. Beim Nachweis in dev: `/` leitet auf `/login`, `/api/repos` gibt 401
4. Das Requirement landet in `failed/`, obwohl der Code stimmt
