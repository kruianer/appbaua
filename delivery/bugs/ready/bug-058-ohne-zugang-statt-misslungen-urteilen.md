---
id: bug-058
app: appbaua
req: req-075
priority: high
created: 2026-12-15
---

# Beobachtet

Liegt eine App fast vollständig hinter der Anmeldung und hat der Lauf
keinen Nachweis-Schlüssel, urteilt der Nachweis in dev „misslungen“
statt „ohne Zugang“ — und alle Requirements der Seite landen in
`failed/`, obwohl sie vollständig gebaut und ausgeliefert sind.

In Ischenka sind so 16 Requirements über fünf Seiten (`auftraege`,
`bestellen`, `sicherung`, `zutatenbild`, `rezeptbilder`, dazu `zugang`
und `ki`) nach `failed/` gewandert. Alle 158 Abnahmekriterien sind
abgehakt, kein einziges ist offen. Gegen dev nachgemessen: die Routen
sind da und antworten 401 „Bitte melde dich an.“ — der Code läuft, nur
kommt niemand hinein.

Die Ursache der fehlenden Prüfbarkeit war ein leerer `DEV_PROOF_KEY`
im produktiven Worker (der Schlüssel stand nur in `dev.env`, nicht in
`prod.env`; inzwischen ergänzt). Der Bug hier ist das **Urteil**: Genau
für diesen Fall gibt es „ohne Zugang“, das laut req-075 ausdrücklich
NICHT als Fehlschlag zählt — „ohne Zugang“ zählt als erbracht.

Im Prompt (`lib/page-proof.ts`, `lib/claude-runner.ts`) steht bei
fehlendem Schlüssel nur:

    - Seiten hinter der Anmeldung: Für diesen Lauf ist kein
      Nachweis-Schlüssel eingerichtet ($DEV_PROOF_KEY ist leer).
      Versuche nicht, die Anmeldung zu umgehen.

Dass ein daran gescheiterter Nachweis als „ohne Zugang“ zu werten ist,
sagt der Prompt an dieser Stelle nicht. Die Definition steht nur weit
unten bei den Urteilswörtern.

# Erwartet

Scheitert ein Nachweis ausschließlich daran, dass der Lauf nicht hinter
die Anmeldung kommt, lautet das Urteil „ohne Zugang“, und das
Requirement geht nach `done/` — nicht nach `failed/`. Der Verlauf sagt
je Requirement, was deshalb ungeprüft blieb.

Insbesondere soll der Hinweis auf den fehlenden Schlüssel direkt dabei
sagen, dass das „ohne Zugang“ ergibt, statt die Entscheidung dem Modell
zu überlassen.

# Schritte

1. Ein Repo, dessen dev-Umgebung hinter einer Anmeldung liegt und das
   keinen Nachweis-Zugang hat (z. B. Ischenka).
2. Eine Handbuchseite bauen lassen, deren Requirements
   `LAUFZEITVERHALTEN: ja` tragen.
3. Nach dem Sammel-Deploy läuft der Nachweis; alle Requirements der
   Seite landen in `failed/`, obwohl ihr Code in dev läuft.
