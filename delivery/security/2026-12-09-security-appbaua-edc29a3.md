---
type: security
repo: AppBaua
commit: edc29a3
date: 2026-12-09
---

# Security: AppBaua (edc29a3)

Automatisch erstellt vom appbaua-Worker am 2026-12-09.

Ich habe den Sicherheits-Check gemacht und nichts im Repo geändert. Hier der Bericht:

---

# Security-Bericht: appbaua (edc29a3)

**Hinweis:** Dieses Repo hat keine eigene `delivery/security.md`. Ich habe deshalb nach allgemeinen Best Practices geprüft. Als SOLL habe ich zusätzlich `CLAUDE.md` und `delivery/devops.md` genommen. Danach sind dev und prod absichtlich öffentlich über den Cloudflare-Tunnel erreichbar, man meldet sich per Passkey an (req-023), Secrets liegen nur außerhalb des Repos, und der Nachweis-Zugang (bug-045) darf nur in dev offen sein.

## Kurz-Zusammenfassung

**Ohne Anmeldung kommt man weiter in dev und prod: Ein erfundenes Session-Cookie reicht. Ich habe das heute, am 2026-12-09, erneut live nachgewiesen. Neu ist auch die Übersicht der Geheimnisse (`/api/secrets`) auf diesem Weg offen.**

- **Was sich am Code geändert hat:** Seit dem letzten Bericht (`230baf3`, 02.12.) kamen viele Code-Commits dazu (req-055 bis req-069, bug-044 bis bug-054). Die Middleware hat sich nur um die öffentliche Route `/api/version` geändert. Die Lücke aus Finding 1 besteht deshalb unverändert.
- **Verbessert:** Der Steuerungs-Port des health-agent braucht jetzt einen Schlüssel (req-055). Damit ist ein Teil des früheren Findings 3 behoben.
- **Neues Risiko:** Der lesende Port des health-agent, über den `systemblick` arbeitet, hat keine Anmeldung. Er fragt die Datenbanken als **Superuser** ab. Live belegt: Damit lassen sich die Sitzungs-Tokens von prod im Klartext lesen (42 gültige) und Dateien im DB-Container lesen (Finding 3).
- **Nachweis-Zugang (bug-045) ist korrekt abgeriegelt:** Live geprüft: In prod antwortet er mit 404, in dev ohne Schlüssel mit 401.
- **Keine Abhilfe eingeplant:** `delivery/bugs/ready/` und `delivery/requirements/ready/` sind leer. Aus den Findings ist weiter kein Bug und kein Requirement geworden.
- **Repo weiter öffentlich:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`. Unter `delivery/security/` liegen inzwischen 17 Berichte mit Anleitung zur Umgehung der Anmeldung.
- **Abhängigkeiten weiter verwundbar:** `npm audit --omit=dev` meldet 5 Advisories, davon 1 kritisch und 4 hoch. `next` steht weiter auf 15.5.21.

**Was du tun solltest, in dieser Reihenfolge:**
1. Das Repo auf privat stellen. Dafür braucht es keinen Code.
2. Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten und nur deine E-Mail-Adresse zulassen. Auch dafür braucht es keinen Code.
3. Finding 1 und Finding 3 über den Skill `capture-bug` als Bugs anlegen. Dann behebt der Worker sie, statt sie nur weiter zu melden.

**Was ich nicht prüfen konnte:**
- Es ist kein SSH-Zugang hinterlegt.
- Die Live-Prüfungen der Web-Endpunkte liefen über `fetch` in Node. Ich habe nur lesende GET-Anfragen geschickt, dazu einen POST ohne Schlüssel auf `/api/auth/proof-session`. Ausgewertet habe ich nur Statuscodes und Header.
- Über `systemblick` habe ich nur Abfragen ohne personenbezogenen Inhalt gemacht: Konfiguration (Werte maskiert), aktueller DB-Benutzer, Anzahl der Sitzungen, Länge einer Datei.
- Abfragen auf die Datenbanken anderer Apps scheiterten heute mit „Docker antwortet nicht“. Dass sie gehen, ist deshalb nur aus dem Code erschlossen.
- Chat, Agent-Steuerung und schreibende Endpunkte habe ich nicht angefasst.
- Die GitHub-Einstellungen (Dependabot, Branch Protection) konnte ich nicht abfragen, weil `gh` fehlt.

## Was `systemblick` über das laufende System gezeigt hat

- **Dienste:** 66 von 76 Diensten laufen. Alle fünf Dienste von appbaua laufen in dev und in prod: app, cloudflared, db, health-agent, worker. `lgt-prod-monitoring-watchdog` hängt in einer Neustart-Schleife. Die Dienste von `knipsa-dev` sind beendet. Beides betrifft andere Apps.
- **Konfiguration der App:**
  - Port-Mapping `0.0.0.0:8091→3000` (prod) und `0.0.0.0:8090→3000` (dev).
  - `PROOF_ACCESS_KEY` ist in prod leer und in dev gesetzt.
  - `APP_ORIGIN` passt jeweils zur Umgebung.
  - `HEALTH_AGENT_KEY_FILE` ist gesetzt, der Agent-Schlüssel also aktiv.
- **Datenbank prod:**
  - Die Abfragen laufen als `appbaua` mit `is_superuser=on`.
  - `auth_sessions` hat 207 Zeilen, davon 42 gültig.
  - `pg_read_file('PG_VERSION')` lief ohne Fehler.
- **Backup:** Für appbaua gibt es keinen Backup-Dienst. Andere Apps haben einen, zum Beispiel `knipsa-prod-sicherung-1`.

## Findings

### 1. Session-Cookie wird nicht auf Gültigkeit geprüft (Schweregrad: hoch)

- **Befund:** `middleware.ts:41` prüft nur, ob das Cookie `appbaua_session` vorhanden ist. Ob es gültig ist, prüft die Middleware nicht. Fach-APIs und App-Seiten prüfen die Sitzung danach nicht mehr. `currentUser()` prüft echt, wird aber nur in einzelnen `/api/auth`-Routen aufgerufen. Der Kommentar in der Middleware behauptet eine zweite Prüfung, die es nicht gibt.
- **Live verifiziert am 2026-12-09:**

| Anfrage | dev ohne Cookie | dev mit erfundenem Cookie | prod ohne Cookie | prod mit erfundenem Cookie |
|---|---|---|---|---|
| `/api/repos` | 401 | **200** | 401 | **200** |
| `/api/worker-state` | 401 | **200** | 401 | **200** |
| `/api/secrets` (neu, req-056) | 401 | **200** | 401 | **200** |
| `/` | 307 | **200** | 307 | **200** |

- **Auswirkung:**
  - Jeder im Internet kann alle Daten der App lesen.
  - Neu einsehbar ist die Übersicht aller Geheimnisse auf dem Rechner: Name, App, Umgebung, Datum der letzten Änderung, nicht die Werte. Das ist eine Landkarte für Angreifer.
  - Laut Code kann ein Angreifer außerdem Worker, Repos und Task-Typen steuern, Container neu starten und den Chat bedienen (siehe Finding 2).
- **Empfehlung:**
  - Sofort Cloudflare Access davorschalten.
  - Einen gemeinsamen Wrapper bauen, der `currentUser()` in jedem nicht-öffentlichen Route-Handler und im App-Layout erzwingt.
  - Einen Test ergänzen, der jede Route unter `app/api` mit gefälschtem Cookie aufruft und 401 erwartet.
  - Als Bug mit höchster Priorität anlegen.

### 2. Chat startet Claude Code ohne Rückfrage im Container, der aus dem Internet erreichbar ist (Schweregrad: hoch)

- **Befund:**
  - Die Chat-Route startet Claude mit `--dangerously-skip-permissions` (`lib/claude-runner.ts`).
  - Im App-Container liegen `GITHUB_TOKEN`, `TELEGRAM_BOT_TOKEN`, `PGPASSWORD` und die Claude-Anmeldung. Das ist live verifiziert: Die Variablen sind gesetzt, ihre Werte maskiert.
  - Neu kommt der Agent-Schlüssel dazu, gemountet unter `/agent-key`.
  - Ebenfalls neu ist `systemblick` mit lesendem Superuser-Zugang auf die Datenbanken (siehe Finding 3).
- **Auswirkung:** Zusammen mit Finding 1 kann ein Unbekannter:
  - Code ausführen,
  - die Tokens stehlen,
  - in die Repos pushen,
  - über den Agent-Schlüssel Container auf dem ganzen Host neu starten.
- **Empfehlung:**
  - Zuerst Finding 1 beheben.
  - Den Chat in einen eigenen Container ohne Agent-Schlüssel verlegen.
  - Einen Token verwenden, der nur für die nötigen Repos gilt.
- **Verifikation:** Umgebung und Mounts live verifiziert über `systemblick konfiguration`. Die Ausnutzung habe ich nur aus dem Code erschlossen und bewusst nicht ausgelöst.

### 3. Lesender health-agent-Port ohne Anmeldung, Datenbank-Abfragen als Superuser über alle Apps (Schweregrad: hoch)

- **Befund:**
  - Der Inspect-Port 3101 (`agent/index.ts`, `agent/inspect.ts`) hat keine Anmeldung. Jeder Container im Compose-Netz erreicht ihn: App, Worker und damit auch der Chat.
  - Abfragen laufen als `POSTGRES_USER` des jeweiligen DB-Containers, also als Superuser. Das gilt für jeden DB-Container des Hosts, nicht nur für die von appbaua.
  - Die Sperre in `lib/read-only-sql.ts` verbietet zwar schreibende Anweisungen. `pg_read_file` und `pg_read_binary_file` erlaubt sie aber.
  - Die Sitzungs-Tokens liegen im Klartext in `auth_sessions.id` (`lib/schema.sql:215`).
- **Auswirkung:**
  - Jeder Claude-Lauf kann gültige prod-Sitzungen lesen und sich damit als du anmelden. Das gilt für Worker-Läufe, auch solche, die fremde Repo-Inhalte verarbeiten (Prompt-Injection), und für den Chat.
  - Er kann außerdem personenbezogene Daten aller anderen Apps auf dem Beelink lesen und Dateien im DB-Container lesen.
  - Zusammen mit Finding 1 und 2 steht das jedem im Internet offen.
- **Gegenüber dem Vorbericht verbessert:** Der Steuerungs-Port (restart/exec/env) verlangt jetzt einen Schlüssel (req-055).
  - Die Schlüsseldatei wird allerdings mit Modus `0644` geschrieben (`agent/index.ts:55`).
  - Sie ist in App und Worker gemountet und damit für den Chat lesbar.
  - Die Allowlist der Container fehlt weiter.
  - `isAllowedCommand` prüft weiter keine Argumente.
- **Empfehlung:**
  - Den Inspect-Port ebenfalls mit einem Schlüssel absichern.
  - Für `systemblick` je Datenbank eine eigene Rolle ohne Superuser verwenden, mit `pg_read_all_data`, aber ohne `pg_read_server_files`.
  - `pg_read_file`, `pg_read_binary_file` und `pg_ls_dir` in die Sperrliste aufnehmen.
  - Sitzungs-Tokens nur gehasht speichern, also SHA-256 des Cookie-Werts.
  - Eine Allowlist der Container einführen, auf die der Agent zugreifen darf.
- **Verifikation:**
  - Live verifiziert für `appbaua-prod-db-1`: `current_user=appbaua`, `is_superuser=on`, 42 gültige Sitzungen, `pg_read_file` lief durch.
  - Dass auch die Datenbanken anderer Apps abfragbar sind, ist nur aus dem Code erschlossen. Der Versuch auf `knipsa-prod-db-1` und `lgt-prod-db` scheiterte heute mit „Docker antwortet nicht“.

### 4. Öffentliches Repo enthält ausnutzbare Schwachstellenberichte (Schweregrad: hoch)

- **Befund:**
  - `kruianer/appbaua` ist öffentlich.
  - Unter `delivery/security/` liegen 17 Berichte, die genau beschreiben, wie man die Anmeldung umgeht.
  - Unter `delivery/` stehen außerdem Betriebsdetails: die LAN-IP und der SSH-Benutzer des Beelink (`delivery/ssh-tunnel-anleitung.md`).
  - `delivery/devops.md` beschreibt den Nachweis-Zugang samt Header-Namen.
- **Live verifiziert am 2026-12-09:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.
- **Empfehlung:**
  - Das Repo auf privat stellen und danach prüfen, ob der self-hosted Runner noch funktioniert.
  - Alle bisherigen Berichte als öffentlich bekannt behandeln.
  - Nach Spuren von Missbrauch suchen: unbekannte Repos, Chat-Verläufe, Commits, Container-Neustarts.
  - Nach der Behebung von Finding 1 diese Zugangsdaten tauschen: `GITHUB_TOKEN`, die Claude-Anmeldung, `TELEGRAM_BOT_TOKEN` und `PROOF_ACCESS_KEY`/`DEV_PROOF_KEY`.

### 5. Abhängigkeiten mit bekannten Lücken (Schweregrad: hoch)

- **Befund:** `npm audit --omit=dev` meldet am 2026-12-09 5 Advisories, davon 1 kritisch und 4 hoch. Der Stand ist derselbe wie im letzten Bericht.

| Paket | installiert | betroffen | Schweregrad |
|---|---|---|---|
| `next` | 15.5.21 | ≤ 16.3.0-preview.10 (u. a. Codeausführung in der Bild-API ohne Anmeldung, Cache Poisoning, DoS) | kritisch |
| `sharp` | 0.34.5 | ≤ 0.35.5-rc.1 (libvips, libheif, librsvg) | hoch |
| `postcss` | 8.4.31 | ≤ 8.5.22 | hoch |
| `nanoid` | 3.3.16 | < 3.3.18 | hoch |
| `source-map-js` | 1.2.1 | 1.0.0–1.2.1 | hoch |

- **Bild-API:** `/_next/image` ist aus dem Matcher der Middleware ausgenommen (`middleware.ts:58`). Sie ist deshalb ohne Cookie erreichbar.
- **Empfehlung:**
  - `npm audit fix` ausführen und `next` auf die neueste 15.5.x heben. Danach mit `npm audit` prüfen, was übrig bleibt.
  - Das Upgrade auf Next 16.x als eigenes Requirement planen.
  - `images.unoptimized` setzen, falls die App die Bild-API nicht braucht.
- **Verifikation:** `npm audit` und die installierte Version von `next` live verifiziert. Ob sich die Lücken ausnutzen lassen, habe ich nicht getestet.

### 6. Kein HTTPS-Zwang, keine Security-Header, Port offen im ganzen LAN (Schweregrad: mittel)

- **Befund:**
  - `http://dev.appbaua.com/login` und `http://app.appbaua.com/login` liefern 200 und leiten nicht auf HTTPS um.
  - `Strict-Transport-Security` und `Content-Security-Policy` fehlen.
  - Der Header `X-Powered-By: Next.js` wird ausgeliefert.
  - Die App ist über `0.0.0.0:8090` (dev) und `0.0.0.0:8091` (prod) zusätzlich per HTTP im ganzen Netz erreichbar.
- **Empfehlung:**
  - In Cloudflare „Always Use HTTPS“ und HSTS aktivieren.
  - In `next.config.ts` CSP und `X-Frame-Options` setzen und `poweredByHeader: false` eintragen.
  - Das Port-Mapping auf `127.0.0.1` begrenzen.
- **Verifikation:** Umleitung, Header und Port-Mapping live verifiziert am 2026-12-09.

### 7. Keine Backup- und Wiederherstellungsstrategie (Schweregrad: mittel)

- **Befund:**
  - Im Repo gibt es kein Backup-Skript, kein Restore-Skript und keinen Restore-Nachweis.
  - Auf dem Host gibt es keinen Backup-Dienst für appbaua.
  - Das Volume `db-data` enthält Passkeys, Hashes der Backup-Codes, Sessions, die Repo-Konfiguration und den Worker-Verlauf.
- **Empfehlung:**
  - Regelmäßig einen verschlüsselten `pg_dump` an einen Ort außerhalb des Beelink schreiben.
  - Die Wiederherstellung testen.
  - Die Backup-Erwartung über den Skill `setup-security` festhalten.
- **Verifikation:** Code/Config geprüft und Dienstliste live über `systemblick dienste` geprüft. Ein Backup auf Host-Ebene außerhalb von Docker kann ich nicht ausschließen.

### 8. Anmeldung nach Passkey-Registrierung nutzt die ID aus dem Request (Schweregrad: mittel)

- **Befund:** `lib/auth-finish-registration.ts:26` sucht den Benutzer über `response.id` aus dem Request, nicht über die verifizierte Credential-ID.
- **Auswirkung:** Wer eine gültige Einladung hat und die Credential-ID eines anderen Nutzers kennt, kann sich als dieser Nutzer anmelden.
- **Empfehlung:** Nur mit der verifizierten Credential-ID bzw. mit der `userId` aus der Zeremonie arbeiten. Dazu einen Regressionstest ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 9. Kein Rate-Limit auf den Auth-Routen (Schweregrad: niedrig)

- **Befund:** `/api/auth/*` hat keine Bremse. Das gilt jetzt auch für `/api/auth/proof-session`. Der Schlüssel hat mindestens 32 Zeichen und wird zeitkonstant verglichen. Raten ist daher nicht realistisch, es bleiben aber Lastspitzen.
- **Empfehlung:** In Cloudflare eine Rate-Limiting-Regel für `/api/auth/*` einrichten.
- **Verifikation:** nur aus Code erschlossen.

### 10. Dependabot-Alerts abgeschaltet (Schweregrad: niedrig)

- **Befund:** Am 04.11. waren die Dependabot-Alerts laut GitHub-API abgeschaltet. Seitdem konnte ich das nicht erneut prüfen, weil `gh` fehlt.
- **Empfehlung:** Dependabot-Alerts einschalten und die Branch Protection von `main` kontrollieren.
- **Verifikation:** am 04.11. live verifiziert, heute nicht erneut geprüft.

### 11. Redaction unvollständig (Schweregrad: niedrig)

- **Befund:** `SECRET_ENV_VARS` in `lib/redact.ts` enthält weder `WATCHDOG_TOKEN` noch `PGPASSWORD` noch `CLOUDFLARE_TUNNEL_TOKEN` noch `PROOF_ACCESS_KEY`. `DEV_PROOF_KEY` wird nur in `lib/dev-proof.ts` gesondert entfernt.
- **Empfehlung:** Die Liste erweitern und einen Test ergänzen.
- **Verifikation:** nur aus Code erschlossen, heute erneut geprüft.

### 12. `.gitignore` deckt `deploy/*.env` nicht ab (Schweregrad: niedrig)

- **Befund:** `.gitignore` schließt nur `.env` und `.env*.local` aus. Doku und Compose nennen aber `deploy/*.env`. Eine dort abgelegte Datei würde mitcommittet und wäre im öffentlichen Repo sichtbar.
- **Empfehlung:** `*.env` bzw. `deploy/*.env` in `.gitignore` aufnehmen.
- **Verifikation:** nur aus Code/Config erschlossen.

### 13. Container-Images nicht auf Versionen festgelegt (Schweregrad: niedrig)

- **Befund:** `cloudflare/cloudflared:latest`, `node:22-alpine` und `postgres:17-alpine` sind wandernde Tags. Man kann nicht nachvollziehen, welche Version gerade läuft.
- **Empfehlung:** Die Versionen pinnen und bewusst aktualisieren, zum Beispiel mit Renovate oder Dependabot.
- **Verifikation:** nur aus Code/Config erschlossen.

## Was in Ordnung ist

- **Nachweis-Zugang (bug-045):**
  - Er öffnet nur, wenn ein Schlüssel von mindestens 32 Zeichen gesetzt ist und `APP_ORIGIN` eine dev-Adresse ist.
  - Der Schlüssel wird zeitkonstant verglichen, die Sitzung gilt nur 1 Stunde.
  - Live verifiziert: prod antwortet mit 404, dev ohne Schlüssel mit 401, und `PROOF_ACCESS_KEY` ist in prod leer.
- **`/api/version`:** gibt nur eine Commit-Kennung aus.
- **Steuerungs-Port des health-agent:** verlangt jetzt einen Schlüssel (req-055).
- **Übersicht der Geheimnisse:** zeigt laut Code und Tests keine Werte.
- **Secrets im Repo:** Es liegen keine echten Secrets im Repo. Außer `.env.example` ist keine env-Datei versioniert.
- **Session-Cookie:** Es ist `httpOnly`, `SameSite=Lax` und in Produktion `Secure`. Die Tokens kommen aus sicherem Zufall.
- **Container:** App und Worker laufen nicht als root. Der Agent veröffentlicht keinen Port nach außen.
- **Tunnel:** Er braucht keinen offenen Port am Router.
- **CI:** Der Deploy läuft nur bei `push`, nicht bei Pull Requests aus Forks.
