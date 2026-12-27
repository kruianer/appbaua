---
type: security
repo: AppBaua
commit: 9efc077
date: 2026-12-23
---

# Security: AppBaua (9efc077)

Automatisch erstellt vom appbaua-Worker am 2026-12-23.

# Security-Bericht: appbaua (9efc077)

**Hinweis:** Dieses Repo hat keine `delivery/security.md`, also gibt es keine repo-eigene Sicherheitsvorgabe. Geprüft habe ich nach allgemeinen Best Practices. Als SOLL habe ich zusätzlich `CLAUDE.md` und `delivery/devops.md` genommen. Danach sind dev und prod absichtlich über den Cloudflare-Tunnel öffentlich erreichbar, die Anmeldung läuft per Passkey (req-023), Secrets liegen nur außerhalb des Repos, und der Nachweis-Zugang (bug-045) darf nur in dev offen sein.

## Kurz-Zusammenfassung

**Ein erfundenes Session-Cookie reicht weiterhin, um ohne Anmeldung in dev und in prod zu kommen. Das habe ich heute, am 2026-12-23, erneut live nachgewiesen. Seit dem letzten Bericht (`460e8ab`, 16.12.) ist keines der 13 Findings behoben, und keines ist als Bug oder Requirement eingeplant.**

- **Was sich geändert hat:** 26 Commits kamen dazu, vor allem req-078 bis req-081, bug-059 bis bug-061 und die Homebildschirm-Icons.
  - Sicherheitsrelevant sind davon nur zwei Dinge.
  - `middleware.ts` gibt jetzt zusätzlich `/icons/` ohne Sitzung frei. Dort liegen nur statische Icons und Manifeste, das ist unkritisch.
  - Die neue Route `PATCH /api/repos/[id]/color` prüft die Sitzung wie alle anderen Fach-Routen nicht selbst. Sie ist damit ebenfalls von Finding 1 betroffen.
- **Unverändert:** `lib/auth-finish-registration.ts`, `lib/redact.ts`, `.gitignore`, `agent/index.ts` und `lib/read-only-sql.ts`.
- **Mehr gültige Sitzungen:** In prod gibt es jetzt 72 gültige Sitzungs-Tokens im Klartext. Am 16.12. waren es 55. Insgesamt hat die Tabelle 249 Zeilen.
- **Neu live belegt:** `main` hat laut GitHub-API **keine Branch Protection** (`protected=false`).
- **Abhängigkeiten:** Es sind dieselben 6 Lücken wie zuletzt: 1 kritisch, 4 hoch, 1 mittel. `next` steht weiter auf 15.5.21.
- **Keine Abhilfe eingeplant:** `delivery/bugs/ready/`, `delivery/requirements/ready/` und `delivery/requirements/draft/` sind leer. In `delivery/idea/` liegen nur die Ideen `backup-mit-restore-drill-nachweis.md` und `geheimnis-schranke-vor-dem-push.md`, keine davon ist freigegeben.
- **Repo weiter öffentlich:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.

**Was du tun solltest, in dieser Reihenfolge:**
1. Das Repo auf privat stellen.
2. Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten, nur für deine E-Mail-Adresse. Für Schritt 1 und 2 braucht es keinen Code.
3. Finding 1 und Finding 3 über den Skill `capture-bug` als Bugs anlegen. Dieser Bericht kommt jetzt zum achten Mal in Folge mit denselben Findings. Solange es keinen Bug dazu gibt, behebt der Worker sie nicht.

**Was ich nicht prüfen konnte:**
- Es ist kein SSH-Zugang hinterlegt.
- Die Web-Prüfungen liefen über `fetch` in Node, nur als lesende GET-Anfragen und ein POST ohne Schlüssel auf `/api/auth/proof-session`. Ausgewertet habe ich nur Statuscodes und Header.
- Über `systemblick` habe ich nur Abfragen ohne personenbezogenen Inhalt gemacht: Konfiguration (Werte maskiert), aktueller DB-Benutzer, Superuser-Status, Anzahl der Sitzungen, Länge einer Datei.
- Chat, Agent-Steuerung und schreibende Endpunkte habe ich nicht angefasst.
- Den Status der Dependabot-Alerts konnte ich nicht abfragen, weil `gh` fehlt.

## Was `systemblick` gezeigt hat

- **Dienste:** 83 von 89 laufen. Alle fünf Dienste von appbaua laufen in dev und prod: app, cloudflared, db, health-agent, worker.
- **Konfiguration der App in prod:**
  - Port-Mapping `0.0.0.0:8091→3000`.
  - `PROOF_ACCESS_KEY` ist leer, `APP_ORIGIN=https://app.appbaua.com`.
  - `GITHUB_TOKEN`, `TELEGRAM_BOT_TOKEN` und `PGPASSWORD` sind gesetzt (Werte maskiert).
  - `/agent-key` ist nur lesend gemountet, `/proc` des Hosts ebenfalls nur lesend unter `/host/proc`.
  - `WATCHDOG_TOKEN` ist leer, der Ausfallwächter (req-034) ist also nicht eingerichtet.
- **Konfiguration der App in dev:** Port `0.0.0.0:8090`, `PROOF_ACCESS_KEY` ist gesetzt.
- **Datenbank prod (`appbaua-prod-db-1`):**
  - Abfragen laufen als `appbaua` mit `is_superuser=on`.
  - `auth_sessions` hat 249 Zeilen, davon 72 gültig.
  - `pg_read_file('PG_VERSION')` lief ohne Fehler.
- **Backup:** Für appbaua gibt es keinen Backup-Dienst. knipsa hat einen (`knipsa-*-sicherung-1`).

## Findings

### 1. Session-Cookie wird nicht auf Gültigkeit geprüft (Schweregrad: hoch)

- **Befund:**
  - `middleware.ts:44` prüft nur, ob das Cookie `appbaua_session` vorhanden ist, nicht ob es gültig ist.
  - Fach-APIs und App-Seiten prüfen die Sitzung danach nicht mehr. Das gilt auch für die neue Route `app/api/repos/[id]/color/route.ts`.
  - Der Kommentar in `middleware.ts:7-12` behauptet eine zweite Prüfung, die es nicht gibt.
- **Live verifiziert am 2026-12-23:**

| Anfrage | dev ohne Cookie | dev mit erfundenem Cookie | prod ohne Cookie | prod mit erfundenem Cookie |
|---|---|---|---|---|
| `/api/repos` | 401 | **200** | 401 | **200** |
| `/api/worker-state` | 401 | **200** | 401 | **200** |
| `/api/secrets` | 401 | **200** | 401 | **200** |
| `/` | 307 | **200** | 307 | **200** |

- **Auswirkung:**
  - Jeder im Internet kann alle Daten der App lesen, auch die Übersicht der Geheimnisse des Rechners.
  - Laut Code kann er außerdem Worker, Repos, Farben und Task-Typen steuern, Container neu starten und den Chat bedienen (siehe Finding 2).
- **Empfehlung:**
  - Sofort Cloudflare Access davorschalten.
  - Einen gemeinsamen Wrapper bauen, der `currentUser()` in jedem nicht-öffentlichen Route-Handler und im App-Layout erzwingt.
  - Einen Test ergänzen, der jede Route unter `app/api` mit erfundenem Cookie aufruft und 401 erwartet.
  - Als Bug mit höchster Priorität anlegen.

### 2. Chat startet Claude Code ohne Rückfrage im Container, der aus dem Internet erreichbar ist (Schweregrad: hoch)

- **Befund:**
  - Die Chat-Route startet Claude mit `--dangerously-skip-permissions` (`lib/claude-runner.ts:790`).
  - Im App-Container liegen `GITHUB_TOKEN`, `TELEGRAM_BOT_TOKEN`, `PGPASSWORD`, die Claude-Anmeldung (`/claude-home`) und der Agent-Schlüssel unter `/agent-key`.
  - Dazu kommen `/proc` des Hosts (nur lesend) und `systemblick` mit lesendem Superuser-Zugang auf die Datenbanken (siehe Finding 3).
- **Auswirkung:** Zusammen mit Finding 1 kann ein Unbekannter Code ausführen, die Tokens stehlen, in die Repos pushen, auch nach `main` (siehe Finding 10), und Container auf dem ganzen Host neu starten.
- **Empfehlung:**
  - Zuerst Finding 1 beheben.
  - Den Chat in einen eigenen Container ohne Agent-Schlüssel und ohne Host-`/proc` verlegen.
  - Einen fein-granularen GitHub-Token verwenden, der nur für die nötigen Repos gilt.
- **Verifikation:** Umgebung und Mounts live verifiziert über `systemblick konfiguration`. Die Ausnutzung ist nur aus dem Code erschlossen und bewusst nicht ausgelöst.

### 3. Lesender health-agent-Port ohne Anmeldung, Datenbank-Abfragen als Superuser über alle Apps (Schweregrad: hoch)

- **Befund:**
  - Der Inspect-Port 3101 (`agent/index.ts`, `agent/inspect.ts`) hat keine Anmeldung.
  - Abfragen laufen als `POSTGRES_USER` des jeweiligen DB-Containers, also als Superuser.
  - `lib/read-only-sql.ts` sperrt `pg_read_file`, `pg_read_binary_file` und `pg_ls_dir` nicht.
  - Die Sitzungs-Tokens liegen im Klartext in `auth_sessions.id`.
  - Die Schlüsseldatei des Steuerungs-Ports wird mit Modus `0644` geschrieben (`agent/index.ts:55`).
  - Eine Allowlist der Container fehlt.
- **Auswirkung:**
  - Jeder Claude-Lauf kann die 72 gültigen prod-Sitzungen lesen und sich damit als du anmelden. Das gilt für Worker-Läufe, auch solche, die fremde Inhalte verarbeiten (Prompt-Injection), und für den Chat.
  - Er kann außerdem personenbezogene Daten anderer Apps auf dem Host lesen und Dateien im DB-Container lesen.
- **Empfehlung:**
  - Den Inspect-Port mit einem Schlüssel absichern.
  - Je Datenbank eine eigene Rolle ohne Superuser verwenden, mit `pg_read_all_data`, aber ohne `pg_read_server_files`.
  - Die Datei-Funktionen in die Sperrliste aufnehmen.
  - Sitzungs-Tokens gehasht speichern (SHA-256).
  - Die Schlüsseldatei mit Modus `0600` schreiben und eine Allowlist der Container einführen.
- **Verifikation:** Live verifiziert am 2026-12-23 für `appbaua-prod-db-1`: Superuser, 72 gültige Sitzungen, `pg_read_file` lief durch. Für `knipsa-prod-db-1` (Superuser) live verifiziert am 16.12.

### 4. Öffentliches Repo enthält ausnutzbare Schwachstellenberichte (Schweregrad: hoch)

- **Befund:**
  - `kruianer/appbaua` ist öffentlich.
  - Unter `delivery/security/` liegen Berichte, die genau beschreiben, wie man die Anmeldung umgeht.
  - Dazu kommen Betriebsdetails: LAN-IP und SSH-Benutzer in `delivery/ssh-tunnel-anleitung.md` und der Header-Name des Nachweis-Zugangs in `delivery/devops.md`.
- **Live verifiziert am 2026-12-23:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.
- **Empfehlung:**
  - Das Repo auf privat stellen und danach prüfen, ob der self-hosted Runner noch funktioniert.
  - Die bisherigen Berichte als öffentlich bekannt behandeln und nach Spuren von Missbrauch suchen: unbekannte Repos, Chat-Verläufe, Commits, Container-Neustarts.
  - Nach der Behebung von Finding 1 diese Zugangsdaten tauschen: `GITHUB_TOKEN`, die Claude-Anmeldung, `TELEGRAM_BOT_TOKEN` und `PROOF_ACCESS_KEY`/`DEV_PROOF_KEY`.

### 5. Abhängigkeiten mit bekannten Lücken (Schweregrad: hoch)

- **Befund:** `npm audit --omit=dev` meldet am 2026-12-23 6 Lücken, unverändert seit dem 16.12.

| Paket | betroffen | Schweregrad |
|---|---|---|
| `next` | 15.5.21 installiert (u. a. Codeausführung in der Bild-API ohne Anmeldung, Cache Poisoning, DoS) | kritisch |
| `sharp` | ≤ 0.35.5-rc.1 (libvips CVE-2026-33327/-33328/-35590/-35591) | hoch |
| `postcss` | ≤ 8.5.22 | hoch |
| `nanoid` | < 3.3.18 | hoch |
| `source-map-js` | 1.0.0–1.2.1 | hoch |
| `semver` | 7.0.0–7.8.5 (ReDoS) | mittel |

- **Bild-API:** `/_next/image` ist aus dem Matcher der Middleware ausgenommen (`middleware.ts:61`) und damit ohne Cookie erreichbar.
- **Empfehlung:**
  - `npm audit fix` ausführen und `next` auf die neueste 15.5.x heben.
  - Das Upgrade auf Next 16.x als eigenes Requirement planen.
  - `images.unoptimized` setzen, falls die App die Bild-API nicht braucht.
- **Verifikation:** `npm audit` und die installierte Version live verifiziert. Ob sich die Lücken ausnutzen lassen, habe ich nicht getestet.

### 6. Kein HTTPS-Zwang, keine Security-Header, Port offen im ganzen LAN (Schweregrad: mittel)

- **Befund:**
  - `http://dev.appbaua.com/login` und `http://app.appbaua.com/login` liefern 200 ohne Umleitung auf HTTPS.
  - `Strict-Transport-Security`, `Content-Security-Policy` und `X-Frame-Options` fehlen.
  - Der Header `X-Powered-By: Next.js` wird ausgeliefert.
  - Die Ports `0.0.0.0:8090` (dev) und `0.0.0.0:8091` (prod) sind im ganzen Netz offen.
- **Empfehlung:**
  - In Cloudflare „Always Use HTTPS“ und HSTS aktivieren.
  - In `next.config.ts` CSP und `X-Frame-Options` setzen und `poweredByHeader: false` eintragen.
  - Das Port-Mapping auf `127.0.0.1` begrenzen.
- **Verifikation:** live verifiziert am 2026-12-23.

### 7. Keine Backup- und Wiederherstellungsstrategie (Schweregrad: mittel)

- **Befund:**
  - Im Repo gibt es kein Backup-Skript, kein Restore-Skript und keinen Restore-Nachweis.
  - Auf dem Host gibt es keinen Backup-Dienst für appbaua.
  - Das Volume `db-data` enthält Passkeys, Hashes der Backup-Codes, Sessions, die Repo-Konfiguration und den Worker-Verlauf.
  - Die passende Idee `backup-mit-restore-drill-nachweis.md` liegt unfreigegeben in `delivery/idea/`.
- **Empfehlung:**
  - Die Idee freigeben oder einen verschlüsselten `pg_dump` an einen Ort außerhalb des Beelink einrichten und die Wiederherstellung testen.
  - Die Backup-Erwartung über den Skill `setup-security` festhalten.
- **Verifikation:** Dienstliste live über `systemblick dienste` geprüft, Repo aus Code/Config. Ein Backup auf Host-Ebene außerhalb von Docker kann ich nicht ausschließen.

### 8. Anmeldung nach Passkey-Registrierung nutzt die ID aus dem Request (Schweregrad: mittel)

- **Befund:** `lib/auth-finish-registration.ts:26` sucht den Benutzer über `response.id` aus dem Request, nicht über die verifizierte Credential-ID.
- **Auswirkung:** Wer eine gültige Einladung hat und eine fremde Credential-ID kennt, kann sich als dieser Nutzer anmelden.
- **Empfehlung:** Nur die verifizierte Credential-ID bzw. die `userId` aus der Zeremonie verwenden und einen Regressionstest ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 9. Kein Rate-Limit auf den Auth-Routen (Schweregrad: niedrig)

- **Befund:** `/api/auth/*` hat keine Bremse, auch `/api/auth/proof-session` nicht. Der Schlüssel wird zeitkonstant verglichen, Raten ist also unrealistisch. Lastspitzen sind aber möglich.
- **Empfehlung:** In Cloudflare eine Rate-Limiting-Regel für `/api/auth/*` einrichten.
- **Verifikation:** nur aus Code erschlossen.

### 10. `main` ohne Branch Protection, Dependabot-Alerts abgeschaltet (Schweregrad: mittel, vorher niedrig)

- **Befund:**
  - **Neu live belegt:** `GET /repos/kruianer/appbaua/branches/main` liefert `protected=false`.
  - Die Regel „nie direkt auf `main`, nur per PR, nur der Nutzer merged“ aus `delivery/devops.md` hängt damit allein am Verhalten des Workers. Technisch erzwungen ist sie nicht.
  - Ein gestohlener `GITHUB_TOKEN` (Finding 2) oder ein fehlgeleiteter Lauf kann direkt nach `main` pushen und damit den prod-Deploy auslösen.
  - Am 04.11. waren die Dependabot-Alerts laut API abgeschaltet. Erneut prüfen konnte ich das nicht, weil `gh` fehlt.
- **Empfehlung:**
  - Für `main` eine Branch Protection einrichten: PR erforderlich, kein Force-Push, die Regeln gelten auch für Admins bzw. den Worker-Account.
  - Dependabot-Alerts einschalten.
- **Verifikation:** Branch Protection live verifiziert am 2026-12-23. Dependabot zuletzt live verifiziert am 04.11.

### 11. Redaction unvollständig (Schweregrad: niedrig)

- **Befund:** `SECRET_ENV_VARS` in `lib/redact.ts:41` enthält nur `GITHUB_TOKEN`, `GH_TOKEN` und `TELEGRAM_BOT_TOKEN`. Es fehlen `WATCHDOG_TOKEN`, `PGPASSWORD`, `CLOUDFLARE_TUNNEL_TOKEN`, `PROOF_ACCESS_KEY` und `DEV_PROOF_KEY`.
- **Empfehlung:** Die Liste erweitern und einen Test ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 12. `.gitignore` deckt `deploy/*.env` nicht ab (Schweregrad: niedrig)

- **Befund:** `.gitignore` schließt nur `.env` und `.env*.local` aus. Eine Datei `deploy/dev.env` würde mitcommittet und wäre im öffentlichen Repo sichtbar.
- **Empfehlung:** `*.env` bzw. `deploy/*.env` in `.gitignore` aufnehmen.
- **Verifikation:** nur aus Code/Config erschlossen.

### 13. Container-Images nicht auf Versionen festgelegt (Schweregrad: niedrig)

- **Befund:** `cloudflare/cloudflared:latest` (`docker-compose.yml:292`), `postgres:17-alpine` (`docker-compose.yml:31`) und `node:22-alpine` sind wandernde Tags. Man kann nicht nachvollziehen, welche Version gerade läuft.
- **Empfehlung:** Die Versionen pinnen und bewusst aktualisieren, zum Beispiel mit Renovate oder Dependabot.
- **Verifikation:** nur aus Code/Config erschlossen.

## Was in Ordnung ist

- **Nachweis-Zugang (bug-045):**
  - Live geprüft: prod antwortet mit 404, dev ohne Schlüssel mit 401.
  - `PROOF_ACCESS_KEY` ist in prod leer und in dev gesetzt.
- **`/api/version`:** gibt nur eine Commit-Kennung aus.
- **Neue öffentliche Pfade unter `/icons/`:** Dort liegen nur statische PNG/SVG-Dateien und Manifeste ohne sensible Inhalte.
- **Steuerungs-Port des health-agent:** verlangt einen Schlüssel (req-055).
- **Secrets im Repo:** Es liegen keine echten Secrets im Repo. Außer `.env.example` ist keine env-Datei versioniert.
- **Session-Cookie:** Es ist `httpOnly`, `SameSite=Lax` und in Produktion `Secure`. Die Tokens kommen aus sicherem Zufall.
- **Mounts:** Das Host-Wurzelverzeichnis ist nicht gemountet (bug-005). `/agent-key` und `/host/proc` sind nur lesend eingehängt.
- **Tunnel:** Er braucht keinen offenen Port am Router.
- **CI:** Der Deploy läuft nur bei `push`, nicht bei Pull Requests aus Forks.
