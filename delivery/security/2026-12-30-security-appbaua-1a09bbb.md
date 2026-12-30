---
type: security
repo: AppBaua
commit: 1a09bbb
date: 2026-12-30
---

# Security: AppBaua (1a09bbb)

Automatisch erstellt vom appbaua-Worker am 2026-12-30.

# Security-Bericht: appbaua (1a09bbb)

**Keine repo-spezifische Vorgabe:** `delivery/security.md` fehlt. Ich habe nach allgemeinen Best Practices geprüft und als SOLL `CLAUDE.md` und `delivery/devops.md` herangezogen. Danach sind dev und prod absichtlich öffentlich über den Cloudflare-Tunnel erreichbar, mit Passkey-Anmeldung. Secrets liegen außerhalb des Repos, und der Nachweis-Zugang ist nur in dev offen.

## Kurz-Zusammenfassung

**Die Anmeldung lässt sich in dev und prod weiterhin umgehen: Ein erfundenes Sitzungs-Cookie genügt. Das habe ich am 2026-12-30 erneut live nachgewiesen.**

- **Stand der Findings:** Alle 13 Findings vom 23.12. (`9efc077`) bestehen weiter. Neu ist Finding 5 (self-hosted Runner am öffentlichen Repo). Finding 8 ergänze ich um geerbte Schlüssel in Installs und Tests.
- **Verbessert (bug-064):** Prozesse in Ziel-Repos bekommen die Datenbank-Zugangsdaten des Workers nicht mehr. In diesem Lauf fehlten `PG*` und `DATABASE_URL` tatsächlich.
- **Nichts eingeplant:** `delivery/bugs/ready/`, `delivery/requirements/ready/` und `delivery/requirements/draft/` sind leer. Der Worker behebt die Findings also nicht von selbst.

**Empfohlene Reihenfolge:**
1. Das Repo auf privat stellen. Das entschärft Finding 4 und 5.
2. Cloudflare Access vor beide Domains schalten. Der Worker braucht für den dev-Nachweis eine Ausnahme oder ein Service-Token.
3. Finding 1 als Bug mit höchster Priorität anlegen, danach Finding 3.
4. `npm audit fix` ausführen. Das hebt `next` innerhalb von 15.5.x an.

**Grenzen der Prüfung:**
- SSH habe ich nicht genutzt, im Repo ist kein Zugang für den Worker hinterlegt.
- Bei der Cookie-Prüfung habe ich nur Statuscodes ausgewertet, keine Inhalte.
- Chat, Neustarts und schreibende Fach-Endpunkte habe ich nicht ausgelöst.
- Die Actions-Einstellungen für Fork-PRs und die Dependabot-Alerts habe ich nicht abgefragt.

## Was `systemblick` gezeigt hat

- **Dienste:** 88 von 94 laufen, darunter alle zehn von appbaua. `lgt-prod-monitoring-watchdog` startet ständig neu; das betrifft nicht appbaua.
- **prod-App:** Port 8091 ist auf allen Schnittstellen offen, in dev 8090. `PROOF_ACCESS_KEY` ist in prod leer und in dev gesetzt.
- **Ausfallwächter (req-034):** Er ist in dev und prod nicht eingerichtet, die `WATCHDOG_*`-Werte sind leer.
- **prod-Datenbank:** Abfragen laufen als Superuser. Von 264 Sitzungen sind 83 gültig (am 23.12. waren es 72), bei einem Benutzer.
- **Backup:** Für appbaua gibt es keinen Backup-Dienst.

## Findings

### 1. Sitzungs-Cookie wird nicht auf Gültigkeit geprüft (hoch)

- **Befund:** `middleware.ts` prüft nur, ob ein Cookie vorhanden ist. Die im Kommentar genannte zweite Prüfung fehlt in den Fach-Routen; nur einige Routen unter `/api/auth` prüfen die Sitzung.

| Anfrage | dev ohne / mit erfundenem Cookie | prod ohne / mit erfundenem Cookie |
|---|---|---|
| `/api/repos` | 401 / **200** | 401 / **200** |
| `/api/worker-state` | 401 / **200** | 401 / **200** |
| `/api/secrets` (Namen, keine Werte) | 401 / **200** | 401 / **200** |
| `/` | 307 / **200** | 307 / **200** |

- **Auswirkung:** Jeder im Internet kann App-Daten lesen. Laut Code kann er auch den Worker steuern, Container neu starten und den Chat benutzen.
- **Empfehlung:**
  - Die Sitzung in jeder nicht-öffentlichen Route und Seite gegen den Store prüfen.
  - Einen Test ergänzen, der alle Routen mit ungültigem Cookie aufruft und 401 erwartet.
  - Bis dahin Cloudflare Access vorschalten.
- **Verifikation:** Lesezugriff live verifiziert, Schreibzugriff nur aus Code erschlossen.

### 2. Chat führt Claude ohne Rückfragen im öffentlich erreichbaren Container aus (hoch)

- **Befund:** `lib/claude-runner.ts:790` nutzt `--dangerously-skip-permissions`. Im selben Container liegen GitHub-Token, Telegram-Schlüssel, DB-Passwort, Claude-Anmeldung und der Schlüssel des health-agent.
- **Auswirkung:** Zusammen mit Finding 1 kann ein Unbekannter voraussichtlich Code ausführen und Zugangsdaten stehlen.
- **Empfehlung:** Zuerst Finding 1 beheben. Danach den Chat in einen eigenen Container ohne Agent-Schlüssel und Host-`/proc` verlegen und einen eng begrenzten GitHub-Token verwenden.
- **Verifikation:** Umgebung und Mounts live verifiziert. Die Ausnutzung ist aus Code erschlossen und wurde nicht ausgelöst.

### 3. Lesender health-agent-Zugang ohne Anmeldung und mit Superuser-Rechten (hoch)

- **Befund:**
  - Port 3101 ist nur intern erreichbar, verlangt aber keinen Schlüssel.
  - DB-Abfragen laufen als Superuser, auch bei anderen Apps (`knipsa-prod-db-1`, `wegfara-prod-db-1`).
  - `lib/read-only-sql.ts` sperrt `pg_read_file` nicht.
  - Sitzungs-Tokens liegen ungehasht in `auth_sessions`.
- **Auswirkung:** Ein durch fremde Inhalte manipulierter Claude-Lauf könnte gültige Sitzungen, Daten anderer Apps und Dateien im DB-Container lesen.
- **Empfehlung:**
  - Den Port mit einem Schlüssel schützen und die erlaubten Container auf eine Liste begrenzen.
  - Je Datenbank eine Leserolle ohne Superuser-Rechte und ohne Zugriff auf Auth-Tabellen anlegen.
  - Datei-Funktionen sperren und Sitzungs-Tokens nur gehasht speichern.
- **Verifikation:** Superuser-Rechte und `pg_read_file` (nur auf `PG_VERSION`) live verifiziert. Tokens habe ich nicht ausgelesen; die Klartext-Speicherung ist aus Code und früheren Berichten erschlossen.

### 4. Öffentliches Repo enthält Berichte über offene Lücken (hoch)

- **Befund:** Das Repo ist anonym lesbar. Die Berichte unter `delivery/security/` beschreiben offene Lücken, und **auch dieser Bericht wird dort öffentlich**. `delivery/ssh-tunnel-anleitung.md` nennt zudem LAN-Adresse und SSH-Benutzer.
- **Empfehlung:**
  - Das Repo auf privat stellen und die bisherigen Berichte als bekannt behandeln.
  - Verlauf, Chats, Commits und Neustarts auf Missbrauch prüfen.
  - Nach Behebung von Finding 1 alle Sitzungen löschen und GitHub-Token, Claude-Anmeldung, Telegram- und Nachweis-Schlüssel tauschen.
- **Verifikation:** Sichtbarkeit live verifiziert (`private=false`).

### 5. Self-hosted Runner an einem öffentlichen Repo (hoch, neu)

- **Befund:** Test und Deploy laufen auf dem Beelink, der auch alle prod-Apps betreibt. Der letzte Bericht wertete es als ausreichend, dass der Workflow nur bei `push` startet. **Das korrigiere ich:** Ein Fork-PR kann einen eigenen Workflow mit `pull_request` und dem Runner-Label mitbringen. Davor schützt nur die Freigabe-Einstellung von GitHub.
- **Auswirkung:** Wird ein solcher Lauf freigegeben oder ist keine Freigabe nötig, läuft fremder Code auf dem Host. Der Runner hat Zugriff auf Docker und die env-Dateien.
- **Empfehlung:** Das Repo auf privat stellen. Bleibt es öffentlich, die Freigabe für **alle** externen Beitragenden verlangen und Tests vom Deploy-Runner trennen.
- **Verifikation:** Runner-Label aus der Workflow-Datei, öffentliche Sichtbarkeit live. Die Freigabe-Einstellung ist ungeprüft. Unter den 30 neuesten PRs war keiner aus einem Fork, das Repo hat derzeit 0 Forks.

### 6. Abhängigkeiten mit bekannten Lücken (hoch)

- **Befund:** `npm audit` meldet 6 betroffene Pakete: 1 kritisch, 4 hoch, 1 mittel.

| Paket | installiert | nach `npm audit fix` |
|---|---|---|
| `next` (kritisch) | 15.5.21 | 15.5.31 |
| `sharp` (hoch) | 0.34.5 | 0.35.6 |
| `nanoid` (hoch) | 3.3.16 | 3.3.20 |
| `source-map-js` (hoch) | 1.2.1 | 1.3.0 |
| `postcss` (hoch) | 8.4.31 | 8.4.31, **bleibt offen** |
| `semver` unter `sharp` (mittel) | 7.x | nicht mehr gemeldet |

- **Einordnung:** Zwei `next`-Meldungen betreffen Codeausführung über die Bild-API. `/_next/image` ist in dev und prod ohne Anmeldung erreichbar. Die Windows-Lücke trifft diesen Linux-Betrieb nicht.
- **Empfehlung:** `npm audit fix` ausführen und testen. Die Bild-API abschalten, denn `next/image` wird in `app/` und `components/` nicht verwendet. Für `postcss` das Upgrade auf Next 16 planen.
- **Verifikation:** Versionen und Erreichbarkeit live verifiziert, Fix in einer temporären Kopie durchgerechnet. Die Ausnutzbarkeit habe ich nicht getestet.

### 7. `main` ohne Branch Protection (mittel)

- **Befund:** `main` ist ungeschützt. Die Regel „nur per PR, nur der Nutzer merged“ ist technisch nicht erzwungen, und ein Push auf `main` löst den prod-Deploy aus.
- **Empfehlung:** PR-Pflicht einrichten, Force-Push verbieten und den Worker-Account nicht ausnehmen. Dependabot-Alerts einschalten, sie waren am 04.11. abgeschaltet.
- **Verifikation:** Branch Protection live verifiziert (`protected=false`).

### 8. Installs und Tests in Ziel-Repos erben Schlüssel des Workers (mittel, neu aufgenommen)

- **Befund:** Der Fix zu bug-064 entfernt nur `PG*` und `DATABASE_URL`. `GITHUB_TOKEN` und `DEV_PROOF_KEY` gehen in `lib/workspace.ts` weiter an jeden gestarteten Prozess, also auch an `postinstall`-Skripte. Das Code-Review vom 29.12. nennt das ebenfalls.
- **Auswirkung:** Ein kompromittiertes Paket in einem betreuten Repo könnte den GitHub-Token mit Schreibrecht stehlen.
- **Empfehlung:** Statt einer Sperrliste nur ausdrücklich erlaubte Variablen weitergeben und die Schlüssel nur den Schritten geben, die sie brauchen.
- **Verifikation:** In diesem Claude-Lauf waren beide Variablen gesetzt (live). Für Install und Test aus Code erschlossen.

### 9. Kein HTTPS-Zwang, keine Security-Header, Ports im LAN offen (mittel)

- **Befund:** `/login` antwortet auf beiden Domains auch über HTTP mit 200, ohne Umleitung. HSTS, CSP und `X-Frame-Options` fehlen. Der direkte LAN-Zugang ist laut `devops.md` gewollt, läuft aber unverschlüsselt.
- **Empfehlung:** In Cloudflare „Always Use HTTPS“ und HSTS aktivieren, die Header in `next.config.ts` setzen und `poweredByHeader` abschalten. Wird der LAN-Zugang nicht gebraucht, die Ports an `127.0.0.1` binden.
- **Verifikation:** HTTP, Header und Port-Bindung live verifiziert.

### 10. Kein Backup und kein Wiederherstellungsnachweis (mittel)

- **Befund:** Im Repo ist für appbaua kein Backup eingerichtet, und auf dem Host läuft kein Backup-Dienst dafür. Eine Backup-Erwartung ist nicht festgelegt. Betroffen sind Passkeys, Konfiguration, Chats und Verlauf.
- **Empfehlung:** Die Idee `backup-mit-restore-drill-nachweis.md` freigeben: verschlüsselter Dump außerhalb des Beelink plus getestete Wiederherstellung. Die Erwartung über `setup-security` festhalten.
- **Verifikation:** Dienstliste live geprüft. Ein Backup außerhalb von Docker kann ich nicht ausschließen.

### 11. Passkey-Registrierung meldet anhand einer ungeprüften ID an (mittel)

- **Befund:** `lib/auth-finish-registration.ts` sucht den Benutzer über `response.id` aus der Anfrage statt über die verifizierte Credential-ID.
- **Auswirkung:** Wer eine gültige Einladung hat und eine fremde Credential-ID kennt, könnte sich als deren Besitzer anmelden.
- **Empfehlung:** `finishRegistration` die Benutzer-ID der Zeremonie zurückgeben lassen und nur diese verwenden. Einen Regressionstest ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 12. Kein Rate-Limit auf den Anmelde-Routen (niedrig)

- **Befund:** Im geprüften Code und in der Config ist keine Bremse für `/api/auth/*` eingerichtet.
- **Empfehlung:** Eine Rate-Limit-Regel in Cloudflare anlegen.
- **Verifikation:** aus Code/Config erschlossen. Cloudflare-Regeln konnte ich nicht einsehen.

### 13. Schwärzung im Verlauf kennt nicht alle Schlüssel (niedrig)

- **Befund:** Die allgemeine Liste in `lib/redact.ts` enthält nur `GITHUB_TOKEN`, `GH_TOKEN` und `TELEGRAM_BOT_TOKEN`. Es fehlen `PGPASSWORD`, `WATCHDOG_TOKEN`, `PROOF_ACCESS_KEY` und `DEV_PROOF_KEY`. Letzterer wird laut Compose-Kommentar im Nachweis-Lauf gesondert entfernt.
- **Empfehlung:** Die Liste ergänzen und testen.
- **Verifikation:** nur aus Code erschlossen.

### 14. `.gitignore` deckt `deploy/*.env` nicht ab (niedrig)

- **Befund:** `deploy/dev.env` und `deploy/prod.env` sind als Ablageort dokumentiert, werden aber nicht ignoriert. Sie könnten versehentlich im öffentlichen Repo landen.
- **Empfehlung:** `deploy/*.env` aufnehmen.
- **Verifikation:** aus Config erschlossen. Aktuell ist keine solche Datei versioniert.

### 15. Container-Abbilder nicht festgelegt (niedrig)

- **Befund:** `cloudflared:latest`, `postgres:17-alpine` und `node:22-alpine` sind wandernde Tags. Claude Code und pnpm werden im Worker-Abbild ohne Version installiert.
- **Empfehlung:** Versionen oder Digests festlegen und gezielt aktualisieren.
- **Verifikation:** nur aus Config erschlossen.

## Was in Ordnung ist

- **Nachweis-Zugang:** prod antwortet mit 404, dev ohne Schlüssel mit 401 (live).
- **Secrets im Repo:** Die Mustersuche im aktuellen Stand fand nur Testwerte und Beispiele. In der Historie taucht als env-Datei nur `.env.example` auf.
- **`/api/version`:** gibt nur die Commit-Kennung aus (live).
- **Mounts der App:** kein Docker-Socket und kein Host-Wurzelverzeichnis; `/proc` und Agent-Schlüssel sind nur lesend eingehängt (live).
- **Steuerungs-Port des health-agent:** verlangt laut Code einen Schlüssel (req-055).
