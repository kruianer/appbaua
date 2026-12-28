---
id: bug-064
app: appbaua
priority: high
created: 2026-12-28
---

# Observed

Der Worker gibt seine eigenen Datenbank-Zugangsdaten an alles weiter, was er
in einem Ziel-Repo startet. In `appbaua_prod` liegen dadurch Tabellen von
Mitdenka: In `schema_migrations` stehen 46 Mitdenka-Migrationen, 12 vom
2026-11-09 und 34 vom 2026-12-27 22:11 UTC, während des Laufs an Mitdenka
req-118.

Der Worker-Container hat `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` und
`PGDATABASE` gesetzt (`docker-compose.yml`), und `lib/workspace.ts` startet
Prozesse mit `{ ...process.env, ...opts.env }`. Der Postgres-Treiber eines
Ziel-Repos nimmt diese Werte von selbst, wenn dort keine Datenbank angegeben
ist. Mitdenka hat sich inzwischen selbst abgesichert (64bb25a), jedes andere
Repo ist weiter betroffen.

# Expected

- Claude-Läufe, Installationen, Tests und alle anderen Befehle, die der
  Worker in einem Ziel-Repo startet, bekommen weder `PG*`-Variablen noch
  `DATABASE_URL` des Workers. Das gilt auch, wenn das Ziel-Repo appbaua
  selbst ist.
- Der Worker selbst erreicht seine Datenbank weiterhin.
- Was die Läufe sonst brauchen (z. B. `HOME`, `PATH`, `SYSTEM_INSPECT_URL`,
  `DEV_PROOF_KEY`), kommt weiter an.
- Ein Test hält fest, dass ein gestarteter Prozess diese Variablen nicht
  sieht.

NICHT Teil dieses Bugs: die vorhandenen Mitdenka-Tabellen in `appbaua_prod`
löschen. Das macht der Betreiber nach einem Backup; der Worker rührt sie
nicht an.
