---
type: security
repo: AppBaua
commit: 230baf3
date: 2026-12-02
---

# Security: AppBaua (230baf3)

Automatisch erstellt vom appbaua-Worker am 2026-12-02.

# Security-Bericht: appbaua (230baf3)

**Hinweis:** Dieses Repo hat keine eigene `delivery/security.md`. Ich habe deshalb nach allgemeinen Best Practices geprüft. Als SOLL habe ich zusätzlich `CLAUDE.md` und `delivery/devops.md` genommen. Danach sind dev und prod absichtlich öffentlich über den Cloudflare-Tunnel erreichbar, man meldet sich per Passkey an (req-023), und Secrets liegen nur außerhalb des Repos.

## Kurz-Zusammenfassung

**Ohne Anmeldung kommt man weiter in dev und prod: Ein erfundenes Session-Cookie reicht. Ich habe das heute, am 2026-12-02, erneut live nachgewiesen.**

- **Code unverändert:** Der letzte Code-Commit ist `b84574a` vom 27.10. Seit dem letzten Bericht (`ed04fc0`, 11.11.) kamen nur Doku-Commits dazu: zwei Code-Reviews und eine Idee. `git diff ed04fc0 HEAD` außerhalb von `delivery/` ist leer. Alle Findings aus dem Code bestehen deshalb unverändert weiter.
- **Keine Abhilfe eingeplant:** `delivery/bugs/ready/` und `delivery/requirements/ready/` sind leer. Aus den Findings ist nie ein Bug oder Requirement geworden. Darum bleiben sie offen, Woche für Woche.
- **Repo weiter öffentlich:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`. Damit liegen alle bisherigen Berichte öffentlich, auch die genaue Anleitung, wie man die Anmeldung umgeht.
- **Abhängigkeiten weiter verwundbar:** `npm audit --omit=dev` meldet 5 Advisories, davon 1 kritisch und 4 hoch. `next` steht auf 15.5.21. Version 15.5.29 ist verfügbar und liegt im bestehenden Bereich `^15.5.21`.

**Was der Betreiber tun sollte, in dieser Reihenfolge. Nichts davon braucht Code:**
1. Das Repo auf privat stellen.
2. Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten und nur die E-Mail des Betreibers zulassen.
3. Finding 1 über den Skill `capture-bug` als Bug anlegen. Dann behebt der Worker es, statt es nur weiter zu melden.

**Grenzen dieser Prüfung:**
- Es ist kein SSH-Zugang hinterlegt.
- Live-Prüfungen liefen über `fetch` in Node. Ich habe nur lesende GET-Anfragen geschickt und davon nur Statuscodes und Header ausgewertet.
- Schreibende Endpunkte, Chat, Agent und Datenbank habe ich nicht angefasst.
- Die GitHub-Einstellungen (Dependabot, Branch Protection) konnte ich ohne `gh` nicht abfragen.

## Findings

### 1. Session-Cookie wird nicht auf Gültigkeit geprüft (Schweregrad: hoch)

- **Befund:** `middleware.ts:38` prüft nur, ob das Cookie `appbaua_session` vorhanden ist. Ob es gültig ist, prüft die Middleware nicht. Die Fach-APIs und App-Seiten prüfen die Session danach auch nicht mehr. `currentUser()` prüft echt, wird aber nur in einzelnen `/api/auth`-Routen aufgerufen.
- **Live verifiziert am 2026-12-02:**

| Anfrage | dev ohne Cookie | dev mit erfundenem Cookie | prod ohne Cookie | prod mit erfundenem Cookie |
|---|---|---|---|---|
| `/api/repos` | 401 | **200** | 401 | **200** |
| `/api/worker-state` | 401 | **200** | 401 | **200** |
| `/` | 307 | **200** | 307 | **200** |

- **Auswirkung:** Jeder im Internet kann alle Daten lesen. Laut Code kann er außerdem Worker, Repos und Task-Typen steuern, Container neu starten und den Chat bedienen.
- **Empfehlung:**
  - Sofort Cloudflare Access davorschalten.
  - Einen gemeinsamen Wrapper bauen, der `currentUser()` in jedem nicht-öffentlichen Route-Handler und im App-Layout erzwingt.
  - Einen Test ergänzen, der jede Route unter `app/api` mit gefälschtem Cookie aufruft und 401 erwartet.
  - Als Bug mit höchster Priorität anlegen.

### 2. Chat startet Claude Code ohne Rückfrage im Container, der aus dem Internet erreichbar ist (Schweregrad: hoch)

- **Befund:** Die Chat-Route startet Claude mit `--dangerously-skip-permissions` (`lib/claude-runner.ts:579`). Im selben Container liegen `GITHUB_TOKEN` und die Claude-Anmeldung, und auf die Anmeldung kann geschrieben werden.
- **Auswirkung:** Zusammen mit Finding 1 kann ein Unbekannter Code ausführen, die Tokens stehlen und in die Repos pushen.
- **Empfehlung:**
  - Zuerst Finding 1 beheben.
  - Den Chat in einen eigenen Container verlegen, der keinen Netzweg zum Agenten hat.
  - Einen Token verwenden, der nur für die nötigen Repos gilt.
- **Verifikation:** nur aus Code/Config erschlossen. Ich habe es bewusst nicht ausgelöst.

### 3. Health-Agent ohne Authentifizierung und ohne Container-Allowlist (Schweregrad: hoch)

- **Befund:**
  - `agent/index.ts` hat keine Authentifizierung. Die einzige Grenze ist das Compose-Netz.
  - `env`, `logs` und `restart` wirken auf jeden Container des Hosts (`lib/docker.ts`).
  - `isAllowedCommand` prüft nur das Programm, nicht die Argumente. Damit lässt sich zum Beispiel `psql` mit beliebigen Argumenten aufrufen.
- **Auswirkung:** Über Finding 1 und 2 sind Secrets und Datenbanken aller Apps auf dem Beelink erreichbar, nicht nur die von appbaua.
- **Empfehlung:**
  - Den Agenten mit einem gemeinsamen Geheimnis absichern.
  - Eine Allowlist der überwachten Container einführen.
  - `env` auf die benötigten Variablennamen beschränken.
  - `exec` nur feste Befehle ohne freie Argumente erlauben.
- **Verifikation:** nur aus Code erschlossen, nicht ausgelöst.

### 4. Öffentliches Repo enthält ausnutzbare Schwachstellenberichte (Schweregrad: hoch)

- **Befund:**
  - `kruianer/appbaua` ist öffentlich.
  - Unter `delivery/security/` liegen 16 Berichte, die genau beschreiben, wie man die Anmeldung umgeht.
  - Unter `delivery/` stehen außerdem Betriebsdetails: die LAN-IP und der SSH-Benutzer des Beelink (`delivery/ssh-tunnel-anleitung.md`) sowie die E-Mail des Betreibers.
- **Live verifiziert am 2026-12-02:** Die GitHub-API liefert anonym HTTP 200 mit `private=false`.
- **Empfehlung:**
  - Das Repo auf privat stellen und danach prüfen, ob der self-hosted Runner noch funktioniert.
  - Alle bisherigen Berichte als öffentlich bekannt behandeln.
  - Nach Spuren von Missbrauch suchen: unbekannte Repos, Chat-Verläufe, Commits, Container-Neustarts.
  - Nach der Behebung von Finding 1 `GITHUB_TOKEN`, die Claude-Anmeldung und `TELEGRAM_BOT_TOKEN` rotieren.

### 5. Abhängigkeiten mit bekannten Lücken (Schweregrad: hoch)

- **Befund:** `npm audit --omit=dev` meldet am 2026-12-02 5 Advisories, davon 1 kritisch und 4 hoch. Der Stand ist derselbe wie im letzten Bericht.

| Paket | installiert | betroffen | Schweregrad |
|---|---|---|---|
| `next` | 15.5.21 | ≤ 16.3.0-preview.10 (u. a. Codeausführung in der Bild-API ohne Anmeldung, Cache Poisoning, DoS) | kritisch |
| `sharp` | 0.34.5 | ≤ 0.35.5-rc.1 | hoch |
| `postcss` | 8.4.31 | ≤ 8.5.22 | hoch |
| `nanoid` | 3.3.16 | < 3.3.18 | hoch |
| `source-map-js` | 1.2.1 | 1.0.0–1.2.1 | hoch |

- **Bild-API:** `/_next/image` ist aus dem Matcher der Middleware ausgenommen (`middleware.ts:58`). Sie ist deshalb ohne Cookie erreichbar.
- **Empfehlung:**
  - Sofort `next` auf 15.5.29 heben. Das ist laut npm die neueste 15er-Version. Danach mit `npm audit` prüfen, was übrig bleibt.
  - `sharp` ≥ 0.35.5, `nanoid` ≥ 3.3.18 und `source-map-js` ≥ 1.2.2 ziehen.
  - Das Upgrade auf Next 16.x als eigenes Requirement planen.
  - Die Bild-API abschalten (`images.unoptimized`), falls die App sie nicht braucht.
  - Die Tests mit `NODE_ENV=test` laufen lassen.
- **Verifikation:** `npm audit` und die verfügbaren Versionen live verifiziert. Ob sich die Lücken ausnutzen lassen, habe ich nicht getestet.

### 6. Kein HTTPS-Zwang und keine Security-Header (Schweregrad: mittel)

- **Befund:**
  - `http://dev.appbaua.com/login` und `http://app.appbaua.com/login` liefern 200 und leiten nicht auf HTTPS um.
  - `Strict-Transport-Security` fehlt.
  - Der Header `X-Powered-By: Next.js` wird ausgeliefert.
  - Über `${APP_PORT}:3000` ist die App zusätzlich auf allen Interfaces per HTTP erreichbar (`docker-compose.yml`).
- **Empfehlung:**
  - In Cloudflare „Always Use HTTPS“ und HSTS aktivieren.
  - CSP und `X-Frame-Options` in `next.config.ts` setzen und `poweredByHeader: false` eintragen.
  - Das Port-Mapping auf `127.0.0.1` begrenzen, falls niemand die App direkt im WLAN braucht.
- **Verifikation:** Umleitung, HSTS und `X-Powered-By` live verifiziert am 2026-12-02. Das Port-Mapping und die übrigen Header nur aus Config bzw. aus dem Vorbericht.

### 7. Keine Backup- und Wiederherstellungsstrategie (Schweregrad: mittel)

- **Befund:** Im Repo gibt es kein Backup-Skript, kein Restore-Skript und keinen Restore-Nachweis. Das Volume `db-data` enthält Passkeys, Hashes der Backup-Codes, Sessions, die Repo-Konfiguration und den Worker-Verlauf. Es gibt nur die Idee `delivery/idea/backup-mit-restore-drill-nachweis.md`.
- **Empfehlung:**
  - Regelmäßig einen verschlüsselten `pg_dump` an einen Ort außerhalb des Beelink schreiben.
  - Die Wiederherstellung testen.
  - Die Backup-Erwartung über den Skill `setup-security` festhalten.
- **Verifikation:** nur aus Code/Config erschlossen. Ein Backup auf Host-Ebene kann ich nicht ausschließen.

### 8. Anmeldung nach Passkey-Registrierung nutzt die ID aus dem Request (Schweregrad: mittel)

- **Befund:** `lib/auth-finish-registration.ts:26` sucht den Benutzer über `response.id` aus dem Request, nicht über die verifizierte Credential-ID. Wer eine gültige Einladung hat und die Credential-ID eines anderen Nutzers kennt, kann sich als dieser Nutzer anmelden.
- **Empfehlung:** `signIn` soll nur mit der verifizierten Credential-ID bzw. mit der `userId` aus der Zeremonie arbeiten. Dazu einen Regressionstest ergänzen.
- **Verifikation:** nur aus Code erschlossen.

### 9. Kein Rate-Limit auf den Auth-Routen (Schweregrad: niedrig)

- **Befund:** `/api/auth/*` hat keine Bremse. Die Backup-Codes haben 80 Bit Zufall, Raten ist also nicht realistisch. Es bleiben Lastspitzen und unnötige Challenge-Einträge.
- **Empfehlung:** In Cloudflare eine Rate-Limiting-Regel für `/api/auth/*` einrichten.
- **Verifikation:** nur aus Code erschlossen.

### 10. Dependabot-Alerts abgeschaltet (Schweregrad: niedrig)

- **Befund:** Am 04.11. waren die Dependabot-Alerts laut GitHub-API abgeschaltet. Seitdem konnte ich das nicht erneut prüfen, weil `gh` fehlt.
- **Empfehlung:** Dependabot-Alerts einschalten und die Branch Protection von `main` kontrollieren.
- **Verifikation:** am 04.11. live verifiziert, heute nicht erneut geprüft.

### 11. Redaction unvollständig (Schweregrad: niedrig)

- **Befund:** `SECRET_ENV_VARS` in `lib/redact.ts` enthält weder `WATCHDOG_TOKEN` noch `PGPASSWORD` noch `CLOUDFLARE_TUNNEL_TOKEN`. Taucht einer dieser Werte in einer Ausgabe auf, wird er nicht entfernt.
- **Empfehlung:** Die Liste erweitern und einen Test ergänzen.
- **Verifikation:** nur aus Code erschlossen, heute erneut geprüft.

### 12. `.gitignore` deckt `deploy/*.env` nicht ab (Schweregrad: niedrig)

- **Befund:** Doku und Compose nennen `deploy/*.env`, aber `.gitignore` schließt den Pfad nicht aus. Eine dort abgelegte Datei würde mitcommittet und wäre im öffentlichen Repo sichtbar. Der Deploy liest tatsächlich `$HOME/appbaua-env/*.env`.
- **Empfehlung:** `deploy/*.env` in `.gitignore` aufnehmen und die Pfade in der Doku angleichen.
- **Verifikation:** nur aus Code/Config erschlossen.

### 13. Container-Images nicht auf Versionen festgelegt (Schweregrad: niedrig)

- **Befund:** `cloudflare/cloudflared:latest`, `node:22-alpine` und `postgres:17-alpine` sind wandernde Tags. Man kann nicht nachvollziehen, welche Version gerade läuft.
- **Empfehlung:** Die Versionen pinnen und bewusst aktualisieren, zum Beispiel mit Renovate oder Dependabot.
- **Verifikation:** nur aus Code/Config erschlossen.

## Was in Ordnung ist (unverändert)

- **Secrets:** Im Repo liegen keine echten Secrets. Außer `.env.example` ist keine env-Datei versioniert.
- **Session-Cookie:** Es ist `httpOnly`, `SameSite=Lax` und in Produktion `Secure`. Die Tokens kommen aus sicherem Zufall.
- **Container:** App und Worker laufen nicht als root. Der Agent veröffentlicht keinen Port.
- **Tunnel:** Er braucht keinen offenen Port am Router.
- **CI:** Der Deploy läuft nur bei `push`, nicht bei Pull Requests aus Forks.
