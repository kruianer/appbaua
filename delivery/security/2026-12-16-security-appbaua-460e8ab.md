---
type: security
repo: AppBaua
commit: 460e8ab
date: 2026-12-16
---

# Security: AppBaua (460e8ab)

Automatisch erstellt vom appbaua-Worker am 2026-12-16.

# Security-Bericht: appbaua (460e8ab)

**Hinweis:** Dieses Repo hat keine eigene `delivery/security.md`, also keine repo-spezifische Vorgabe. Geprüft habe ich deshalb nach allgemeinen Best Practices. Als SOLL habe ich zusätzlich `CLAUDE.md` und `delivery/devops.md` genommen. Danach sind dev und prod absichtlich öffentlich über den Cloudflare-Tunnel erreichbar, die Anmeldung läuft per Passkey (req-023), Secrets liegen nur außerhalb des Repos, und der Nachweis-Zugang (bug-045) darf nur in dev offen sein.

## Kurz-Zusammenfassung

**Ein erfundenes Session-Cookie reicht weiterhin, um ohne Anmeldung in dev und prod zu kommen. Das habe ich heute, am 2026-12-16, erneut live nachgewiesen. Seit dem letzten Bericht (`edc29a3`, 09.12.) ist keines der damaligen Findings behoben.**

- **Was sich geändert hat:** 63 Commits kamen dazu, vor allem das Handbuch (req-074/075/077), der Rückbau des Business-Requirements-Wegs und bug-055 bis bug-058. Sicherheitsrelevant ist davon nichts: `middleware.ts`, `lib/auth-finish-registration.ts`, `lib/redact.ts`, `.gitignore` und `agent/index.ts` sind unverändert. `lib/read-only-sql.ts` hat nur `pager=off` bekommen.
- **Jetzt live belegt (vorher nur aus dem Code erschlossen):** `systemblick` fragt auch die Datenbanken anderer Apps als Superuser ab. Bei `knipsa-prod-db-1` lieferte die Abfrage `current_user=knipsa` und `is_superuser=on`.
- **Mehr offene Sitzungen:** In prod gibt es jetzt 55 gültige Sitzungs-Tokens im Klartext, am 09.12. waren es 42. Insgesamt sind es 228 Zeilen.
- **Abhängigkeiten:** `npm audit --omit=dev` meldet 6 Lücken: 1 kritisch, 4 hoch und neu 1 mittel (`semver`, ReDoS). `next` steht weiter auf 15.5.21.
- **Keine Abhilfe eingeplant:** `delivery/bugs/ready/`, `delivery/requirements/ready/` und `delivery/requirements/draft/` sind leer.
- **Repo weiter öffentlich:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.

**Was du tun solltest, in dieser Reihenfolge:**
1. Das Repo auf privat stellen.
2. Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten, nur für deine E-Mail-Adresse. Für Schritt 1 und 2 braucht es keinen Code.
3. Finding 1 und Finding 3 über den Skill `capture-bug` als Bugs anlegen. Solange es keinen Bug dazu gibt, behebt der Worker sie nicht, sondern meldet sie nur Woche für Woche neu.

**Was ich nicht prüfen konnte:**
- Es ist kein SSH-Zugang hinterlegt.
- Die Web-Prüfungen liefen über `fetch` in Node, nur als lesende GET-Anfragen und ein POST ohne Schlüssel auf `/api/auth/proof-session`. Ausgewertet habe ich nur Statuscodes und Header.
- Über `systemblick` habe ich nur Abfragen ohne personenbezogenen Inhalt gemacht: Konfiguration (Werte maskiert), aktueller DB-Benutzer, Superuser-Status, Anzahl der Sitzungen, Länge einer Datei.
- Chat, Agent-Steuerung und schreibende Endpunkte habe ich nicht angefasst.
- Dependabot und Branch Protection konnte ich nicht abfragen, weil `gh` fehlt.

## Was `systemblick` gezeigt hat

- **Dienste:** 72 von 78 laufen. Alle fünf Dienste von appbaua laufen in dev und prod: app, cloudflared, db, health-agent, worker.
- **Konfiguration der App in prod:**
  - Port-Mapping `0.0.0.0:8091→3000`.
  - `PROOF_ACCESS_KEY` ist leer, `APP_ORIGIN=https://app.appbaua.com`.
  - `GITHUB_TOKEN`, `TELEGRAM_BOT_TOKEN` und `PGPASSWORD` sind gesetzt (Werte maskiert).
  - `/agent-key` ist gemountet.
  - `WATCHDOG_TOKEN` ist leer.
- **Konfiguration der App in dev:** Port `0.0.0.0:8090`, `PROOF_ACCESS_KEY` ist gesetzt.
- **Datenbank prod (`appbaua-prod-db-1`):**
  - Abfragen laufen als `appbaua` mit `is_superuser=on`.
  - `auth_sessions` hat 228 Zeilen, davon 55 gültig.
  - `pg_read_file('PG_VERSION')` lief ohne Fehler.
- **Andere Apps:** In `knipsa-prod-db-1` laufen die Abfragen als `knipsa` mit `is_superuser=on`.
- **Backup:** Für appbaua gibt es keinen Backup-Dienst. knipsa hat einen (`knipsa-*-sicherung-1`).

## Findings

### 1. Session-Cookie wird nicht auf Gültigkeit geprüft (Schweregrad: hoch)

- **Befund:**
  - `middleware.ts:41` prüft nur, ob das Cookie `appbaua_session` vorhanden ist, nicht ob es gültig ist.
  - Fach-APIs und App-Seiten prüfen die Sitzung danach nicht mehr.
  - Der Kommentar in `middleware.ts:7-11` behauptet eine zweite Prüfung, die es nicht gibt.
- **Live verifiziert am 2026-12-16:**

| Anfrage | dev ohne Cookie | dev mit erfundenem Cookie | prod ohne Cookie | prod mit erfundenem Cookie |
|---|---|---|---|---|
| `/api/repos` | 401 | **200** | 401 | **200** |
| `/api/worker-state` | 401 | **200** | 401 | **200** |
| `/api/secrets` | 401 | **200** | 401 | **200** |
| `/` | 307 | **200** | 307 | **200** |

- **Auswirkung:**
  - Jeder im Internet kann alle Daten der App lesen, auch die Übersicht der Geheimnisse des Rechners.
  - Laut Code kann er außerdem Worker, Repos und Task-Typen steuern, Container neu starten und den Chat bedienen (siehe Finding 2).
- **Empfehlung:**
  - Sofort Cloudflare Access davorschalten.
  - Einen gemeinsamen Wrapper bauen, der `currentUser()` in jedem nicht-öffentlichen Route-Handler und im App-Layout erzwingt.
  - Einen Test ergänzen, der jede Route unter `app/api` mit erfundenem Cookie aufruft und 401 erwartet.
  - Als Bug mit höchster Priorität anlegen.

### 2. Chat startet Claude Code ohne Rückfrage im Container, der aus dem Internet erreichbar ist (Schweregrad: hoch)

- **Befund:**
  - Die Chat-Route startet Claude mit `--dangerously-skip-permissions` (`lib/claude-runner.ts`).
  - Im App-Container liegen `GITHUB_TOKEN`, `TELEGRAM_BOT_TOKEN`, `PGPASSWORD`, die Claude-Anmeldung und der Agent-Schlüssel unter `/agent-key`.
  - Dazu kommt `systemblick` mit lesendem Superuser-Zugang auf die Datenbanken (siehe Finding 3).
- **Auswirkung:** Zusammen mit Finding 1 kann ein Unbekannter Code ausführen, die Tokens stehlen, in die Repos pushen und Container auf dem ganzen Host neu starten.
- **Empfehlung:**
  - Zuerst Finding 1 beheben.
  - Den Chat in einen eigenen Container ohne Agent-Schlüssel verlegen.
  - Einen GitHub-Token verwenden, der nur für die nötigen Repos gilt.
- **Verifikation:** Umgebung und Mounts live verifiziert über `systemblick konfiguration`. Die Ausnutzung ist nur aus dem Code erschlossen und bewusst nicht ausgelöst.

### 3. Lesender health-agent-Port ohne Anmeldung, Datenbank-Abfragen als Superuser über alle Apps (Schweregrad: hoch)

- **Befund:**
  - Der Inspect-Port 3101 (`agent/index.ts`, `agent/inspect.ts`) hat keine Anmeldung.
  - Abfragen laufen als `POSTGRES_USER` des jeweiligen DB-Containers, also als Superuser.
  - `lib/read-only-sql.ts` sperrt `pg_read_file`, `pg_read_binary_file` und `pg_ls_dir` nicht.
  - Die Sitzungs-Tokens liegen im Klartext in `auth_sessions.id`.
  - Die Schlüsseldatei des Steuerungs-Ports wird weiter mit Modus `0644` geschrieben (`agent/index.ts:55`).
  - Eine Allowlist der Container fehlt.
- **Auswirkung:**
  - Jeder Claude-Lauf kann gültige prod-Sitzungen lesen und sich damit als du anmelden. Das gilt für Worker-Läufe, auch solche, die fremde Inhalte verarbeiten (Prompt-Injection), und für den Chat.
  - Er kann außerdem personenbezogene Daten anderer Apps auf dem Host lesen und Dateien im DB-Container lesen.
- **Empfehlung:**
  - Den Inspect-Port mit einem Schlüssel absichern.
  - Je Datenbank eine eigene Rolle ohne Superuser verwenden, mit `pg_read_all_data`, aber ohne `pg_read_server_files`.
  - Die Datei-Funktionen in die Sperrliste aufnehmen.
  - Sitzungs-Tokens gehasht speichern (SHA-256).
  - Die Schlüsseldatei mit Modus `0600` schreiben und eine Allowlist der Container einführen.
- **Verifikation:** Live verifiziert am 2026-12-16 für `appbaua-prod-db-1` (Superuser, 55 gültige Sitzungen, `pg_read_file` lief durch) und neu auch für `knipsa-prod-db-1` (Superuser).

### 4. Öffentliches Repo enthält ausnutzbare Schwachstellenberichte (Schweregrad: hoch)

- **Befund:**
  - `kruianer/appbaua` ist öffentlich.
  - Unter `delivery/security/` liegen Berichte, die genau beschreiben, wie man die Anmeldung umgeht.
  - Dazu kommen Betriebsdetails: LAN-IP und SSH-Benutzer in `delivery/ssh-tunnel-anleitung.md` und der Header-Name des Nachweis-Zugangs in `delivery/devops.md`.
- **Live verifiziert am 2026-12-16:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.
- **Empfehlung:**
  - Das Repo auf privat stellen und danach prüfen, ob der self-hosted Runner noch funktioniert.
  - Die bisherigen Berichte als öffentlich bekannt behandeln und nach Spuren von Missbrauch suchen: unbekannte Repos, Chat-Verläufe, Commits, Container-Neustarts.
  - Nach der Behebung von Finding 1 diese Zugangsdaten tauschen: `GITHUB_TOKEN`, die Claude-Anmeldung, `TELEGRAM_BOT_TOKEN` und `PROOF_ACCESS_KEY`/`DEV_PROOF_KEY`.

### 5. Abhängigkeiten mit bekannten Lücken (Schweregrad: hoch)

- **Befund:** `npm audit --omit=dev` meldet am 2026-12-16 6 Lücken.

| Paket | installiert / betroffen | Schweregrad |
|---|---|---|
| `next` | 15.5.21 (u. a. Codeausführung in der Bild-API ohne Anmeldung, Cache Poisoning, DoS) | kritisch |
| `sharp` | ≤ 0.35.5-rc.1 (libvips, libheif, librsvg) | hoch |
| `postcss` | ≤ 8.5.22 (Dateien lesen über sourceMappingURL) | hoch |
| `nanoid` | < 3.3.18 | hoch |
| `source-map-js` | 1.0.0–1.2.1 | hoch |
| `semver` (unter `sharp`) | 7.0.0–7.8.5, ReDoS, **neu** | mittel |

- **Bild-API:** `/_next/image` ist aus dem Matcher der Middleware ausgenommen (`middleware.ts:58`) und damit ohne Cookie erreichbar.
- **Empfehlung:**
  - `npm audit fix` ausführen und `next` auf die neueste 15.5.x heben.
  - Das Upgrade auf Next 16.x als eigenes Requirement planen.
  - `images.unoptimized` setzen, falls die App die Bild-API nicht braucht.
- **Verifikation:** `npm audit` und die installierte Version live verifiziert. Ob sich die Lücken ausnutzen lassen, habe ich nicht getestet.

### 6. Kein HTTPS-Zwang, keine Security-Header, Port offen im ganzen LAN (Schweregrad: mittel)

- **Befund:**
  - `http://dev.appbaua.com/login` und `http://app.appbaua.com/login` liefern 200 ohne Umleitung auf HTTPS.
  - `Strict-Transport-Security` und `Content-Security-Policy` fehlen.
  - Der Header `X-Powered-By: Next.js` wird ausgeliefert.
  - Die Ports `0.0.0.0:8090` (dev) und `0.0.0.0:8091` (prod) sind im ganzen Netz offen.
- **Empfehlung:**
  - In Cloudflare „Always Use HTTPS“ und HSTS aktivieren.
  - In `next.config.ts` CSP und `X-Frame-Options` setzen und `poweredByHeader: false` eintragen.
  - Das Port-Mapping auf `127.0.0.1` begrenzen.
- **Verifikation:** live verifiziert am 2026-12-16.

### 7. Keine Backup- und Wiederherstellungsstrategie (Schweregrad: mittel)

- **Befund:**
  - Im Repo gibt es kein Backup-Skript, kein Restore-Skript und keinen Restore-Nachweis.
  - Auf dem Host gibt es keinen Backup-Dienst für appbaua.
  - Das Volume `db-data` enthält Passkeys, Hashes der Backup-Codes, Sessions, die Repo-Konfiguration und den Worker-Verlauf.
- **Empfehlung:**
  - Einen verschlüsselten `pg_dump` an einen Ort außerhalb des Beelink schreiben und die Wiederherstellung testen.
  - Die Backup-Erwartung über den Skill `setup-security` festhalten.
- **Verifikation:** Code/Config geprüft und Dienstliste live über `systemblick dienste` geprüft. Ein Backup auf Host-Ebene außerhalb von Docker kann ich nicht ausschließen.

### 8. Anmeldung nach Passkey-Registrierung nutzt die ID aus dem Request (Schweregrad: mittel)

- **Befund:** `lib/auth-finish-registration.ts:26` sucht den Benutzer über `response.id` aus dem Request, nicht über die verifizierte Credential-ID.
- **Auswirkung:** Wer eine gültige Einladung hat und eine fremde Credential-ID kennt, kann sich als dieser Nutzer anmelden.
- **Empfehlung:** Nur die verifizierte Credential-ID bzw. die `userId` aus der Zeremonie verwenden und einen Regressionstest ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 9. Kein Rate-Limit auf den Auth-Routen (Schweregrad: niedrig)

- **Befund:** `/api/auth/*` hat keine Bremse, auch `/api/auth/proof-session` nicht. Der Schlüssel wird zeitkonstant verglichen, Raten ist also unrealistisch. Lastspitzen sind aber möglich.
- **Empfehlung:** In Cloudflare eine Rate-Limiting-Regel für `/api/auth/*` einrichten.
- **Verifikation:** nur aus Code erschlossen.

### 10. Dependabot-Alerts abgeschaltet (Schweregrad: niedrig)

- **Befund:** Am 04.11. waren die Dependabot-Alerts laut GitHub-API abgeschaltet. Seitdem konnte ich das nicht erneut prüfen, weil `gh` fehlt.
- **Empfehlung:** Dependabot-Alerts einschalten und die Branch Protection von `main` kontrollieren.
- **Verifikation:** am 04.11. live verifiziert, heute nicht erneut geprüft.

### 11. Redaction unvollständig (Schweregrad: niedrig)

- **Befund:** `SECRET_ENV_VARS` in `lib/redact.ts:41` enthält nur `GITHUB_TOKEN`, `GH_TOKEN` und `TELEGRAM_BOT_TOKEN`. Es fehlen `WATCHDOG_TOKEN`, `PGPASSWORD`, `CLOUDFLARE_TUNNEL_TOKEN` und `PROOF_ACCESS_KEY`.
- **Empfehlung:** Die Liste erweitern und einen Test ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 12. `.gitignore` deckt `deploy/*.env` nicht ab (Schweregrad: niedrig)

- **Befund:** `.gitignore` schließt nur `.env` und `.env*.local` aus. Eine Datei `deploy/*.env` würde mitcommittet und wäre im öffentlichen Repo sichtbar.
- **Empfehlung:** `*.env` bzw. `deploy/*.env` in `.gitignore` aufnehmen.
- **Verifikation:** nur aus Code/Config erschlossen.

### 13. Container-Images nicht auf Versionen festgelegt (Schweregrad: niedrig)

- **Befund:** `cloudflare/cloudflared:latest`, `node:22-alpine` und `postgres:17-alpine` sind wandernde Tags. Man kann nicht nachvollziehen, welche Version gerade läuft.
- **Empfehlung:** Die Versionen pinnen und bewusst aktualisieren, zum Beispiel mit Renovate oder Dependabot.
- **Verifikation:** nur aus Code/Config erschlossen.

## Was in Ordnung ist

- **Nachweis-Zugang (bug-045):**
  - Live geprüft: prod antwortet mit 404, dev ohne Schlüssel mit 401.
  - `PROOF_ACCESS_KEY` ist in prod leer und in dev gesetzt.
- **Neuer Nachweis-Prompt (bug-058):** Er fordert ausdrücklich, die Anmeldung nicht zu umgehen.
- **`/api/version`:** gibt nur eine Commit-Kennung aus.
- **Steuerungs-Port des health-agent:** verlangt einen Schlüssel (req-055).
- **Secrets im Repo:** Es liegen keine echten Secrets im Repo. Außer `.env.example` ist keine env-Datei versioniert.
- **Session-Cookie:** Es ist `httpOnly`, `SameSite=Lax` und in Produktion `Secure`. Die Tokens kommen aus sicherem Zufall.
- **Container:** App und Worker laufen nicht als root.
- **Tunnel:** Er braucht keinen offenen Port am Router.
- **CI:** Der Deploy läuft nur bei `push`, nicht bei Pull Requests aus Forks.
