---
type: code-review
repo: AppBaua
commit: da677d6
date: 2026-11-17
---

# Code-Review: AppBaua (da677d6)

Automatisch erstellt vom appbaua-Worker am 2026-11-17.

# Code-Review appbaua (Branch `dev`, Stand da677d6)

Vorheriger Bericht: [delivery/reviews/2026-11-10-code-review-appbaua-5721512.md](delivery/reviews/2026-11-10-code-review-appbaua-5721512.md).

**Seit dem letzten Bericht hat sich kein Code geändert, zum dritten Mal in Folge.** Zwischen `5721512` und `da677d6` liegen 3 Commits, und alle betreffen nur `delivery/`:

- `ed04fc0`: der Review-Bericht vom 10.11.
- `3e28b85`: der Security-Bericht vom 11.11. (`delivery/security/2026-11-11-security-appbaua-ed04fc0.md`)
- `da677d6`: eine neue Idee (`delivery/idea/eichstrecke-worker-verhalten-messen.md`)

`git diff --stat 5721512 HEAD` zeigt nur diese drei Dateien. Der letzte Commit, der Code ändert, ist `b84574a` (bug-042) vom 27.10.2026. Es gibt also keinen Diff zu prüfen. Ich habe stattdessen im Code nachgesehen, ob die Hauptbefunde noch offen sind, das Quality Gate erneut laufen lassen und die neue Idee am Code geprüft. Ich habe keinen Code geändert und nichts committet oder gepusht.

**Quality Gate (in dieser Sitzung ausgeführt):**

- `NODE_ENV=test npx vitest run`: **1543 von 1552 grün**, 9 übersprungen, 98 Testdateien. Unverändert.
- `npm run typecheck`: keine Fehler.
- `npm run lint`: dieselben 5 `react-hooks/exhaustive-deps`-Warnungen wie bisher.
- `npm audit`: **1 critical, 4 high**, unverändert. In `package.json` steht weiter `next@^15.5.21`.
- `origin/dev` ist jetzt **12 Commits** vor `origin/main`. `main` wurde zuletzt am 23.10.2026 aktualisiert. Von diesen 12 Commits würde für prod nur bug-042 etwas ändern, die übrigen betreffen nur `delivery/`.

---

## Kritisch: weiter offen, im Code nachgesehen

### 1. Ein erfundenes Session-Cookie gibt vollen Zugriff, und dafür gibt es weiter keinen Bug

`middleware.ts:38` prüft weiter nur, ob überhaupt ein Cookie da ist: `Boolean(request.cookies.get(SESSION_COOKIE)?.value)`. Der Kommentar in `middleware.ts:4-12` stimmt nicht. Er behauptet, ein gefälschter Cookie werde „at that second check“ abgewiesen. Diese zweite Prüfung gibt es in den Fach-APIs und im App-Layout aber nicht.

Der Security-Bericht vom 11.11. hat die Lücke **erneut live auf dev und prod nachgewiesen**. Mit einem erfundenen Cookie antworten `/api/repos`, `/api/worker-state`, `/api/run-log` und `/` mit 200. Außerdem bestätigt er:

- **Das Repo ist weiter öffentlich.** Die GitHub-API liefert anonym `private=false`. Damit kann jeder die Anleitung zur Umgehung lesen, auch diesen Bericht, sobald er gepusht ist.
- Zusammen mit dem Chat (`--dangerously-skip-permissions`, `GITHUB_TOKEN` im Container) und dem Health-Agent ohne Anmeldung reicht der mögliche Schaden bis zu den anderen Apps auf dem Beelink.

`delivery/bugs/ready/` und `delivery/requirements/ready/` sind **weiterhin leer**. Das stelle ich jetzt zum vierten Mal in Folge fest. Ohne eine Datei dort arbeitet der Worker den Befund nie ab.

**Empfehlung, in dieser Reihenfolge:**

1. Das Repo auf privat stellen.
2. Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten. Dafür muss kein Code geändert werden.
3. Mit `capture-bug` einen Bug anlegen. Der Fix gehört in einen gemeinsamen Helfer, der `currentUser()` in jeder nicht-öffentlichen Route und im App-Layout aufruft. Dazu ein Test, der jede Route unter `app/api` mit gefälschtem Cookie aufruft und 401 erwartet. Den Kommentar in `middleware.ts` richtigstellen.

### 2. Die Registrierung meldet mit der Credential-ID an, die der Client schickt

`lib/auth-finish-registration.ts:26` ruft weiter `getAuthStore().getCredential(response.id)` auf, und `response.id` kommt aus dem Request-Body. Die Anmeldung sollte die ID verwenden, die `finishRegistration` geprüft hat. **Seit acht Wochen offen.**

### 3. Im selben Repo können mehrere Chat-Züge gleichzeitig laufen

`app/api/chat/[repoId]/messages/route.ts:42` ruft weiter `void startChatTurn(repo, content)` auf, ohne vorher `isChatTurnRunning` zu prüfen. Laufen zwei Züge, arbeiten sie gleichzeitig in derselben Arbeitskopie. Die Lösung ist eine Prüfung mit Antwort 409 und ein Test dazu.

### 4. Container-Neustart ohne Berechtigungsprüfung, Health-Agent ohne Anmeldung

Unverändert seit den Vorberichten. Der Security-Bericht stuft den Agenten als hoch ein (Finding 3): keine Anmeldung, keine Liste erlaubter Container, und `isAllowedCommand` prüft die Argumente nicht.

---

## Wichtig: unverändert, weil sich `lib/` nicht geändert hat

- **`npm audit` meldet 1 critical und 4 high.** Das Update `next` 15.5.29 liegt im erlaubten Versionsbereich. `next.config.ts` enthält weiter keinen `images`-Eintrag, daher ist `/_next/image` ohne Cookie erreichbar. **Seit neun Wochen offen.** Das ist die kleinste Änderung auf dieser Liste, die etwas bewirkt.
- **Die Chat-Arbeitskopie holt nie Änderungen von `origin` nach** (`lib/workspace.ts:606-609`). Vorschlag: `merge --ff-only origin/<branch>`.
- **`checkout -B` kann bei `keepLocalWork` ungepushte Commits verwerfen** (`lib/workspace.ts:712`).
- **Die Liste der Chat-Schritte wächst unbegrenzt**, und der Datei-Store schützt nicht gegen gleichzeitiges Schreiben.
- **Die Repo-Auswahl im Chat lässt sich nicht mit der Tastatur bedienen.**
- **Der Favicon-Abruf hat kein Timeout**, und ein vorübergehender Fehler wird 24 Stunden lang zwischengespeichert.
- Betriebspunkte aus früheren Berichten: `preview.ts` ohne `keepLocalWork`, Netzfehler werden je nach Stelle unterschiedlich erkannt, `Dockerfile.worker`, `discardChanges`/`parkFailed`.

---

## Zum Security-Bericht vom 11.11.

Er ist inhaltlich korrekt. Ich habe zwei Stellen gefunden, die ungenau sind oder neu dazukommen:

- **Ungenau:** Dort steht „Der letzte Code-Commit ist `ecd6289` vom 21.10.“ Tatsächlich ist es `b84574a` (bug-042) vom 27.10. An der Bewertung ändert das nichts.
- **Neu gegenüber meinen Berichten:** Zu Finding 11 fehlen in `lib/redact.ts` neben `WATCHDOG_TOKEN` auch `PGPASSWORD` und `CLOUDFLARE_TUNNEL_TOKEN`. Finding 12: `deploy/*.env` steht nicht in `.gitignore`. Finding 13: Die Container-Images (`cloudflared:latest` u. a.) sind nicht auf Versionen festgelegt. Ich übernehme alle drei, sie sind niedrig eingestuft.

---

## Zur neuen Idee „Eichstrecke“

Ich habe die Aussagen in `delivery/idea/eichstrecke-worker-verhalten-messen.md` am Code geprüft. Sie stimmen:

- `lib/claude-runner.ts` hat **24 Commits** und enthält die genannten Prompt-Funktionen (`fileTaskPrompt`, `testFixPrompt`, `ideaPrompt`, `securityPrompt` u. a.).
- `lib/claude-runner.test.ts` prüft den Text der Prompts, nicht wie ein Modell danach arbeitet.
- Das Modell wird je Repo gewählt (req-028, `lib/repos.ts`). Im Repo gibt es keinen Vergleich, auf den sich diese Wahl stützt.

Die Idee ist sauber abgegrenzt, schlägt nichts vor, was automatisch reagiert, und lässt das Human-Gate unverändert. Sie ist aber teuer: Sie braucht ein eigenes Übungs-Repo, verdeckte Prüfungen und ein eigenes Budget. Außerdem wird sie erst nach mehreren Läufen aussagekräftig. In `delivery/idea/` liegen inzwischen **19 Ideen**, die noch nicht umgesetzt sind, und aus keiner davon ist ein Requirement geworden. Gegenüber Befund 1–3 hat sie keine Priorität.

---

## Kleinere Punkte (unverändert)

- `components/Chat.tsx`, `send()`: `res.ok` wird nicht geprüft.
- Die Favicon-Route setzt kein `X-Content-Type-Options: nosniff`.
- `lib/review-report.ts` setzt einen zweiten Kopf vor jeden Bericht. Deshalb hat dieser Bericht kein eigenes Frontmatter.
- bug-042: Zwei der vier `minWidth: 0` (`Chat.tsx:460`, `:480`) haben keine Wirkung, und der Kommentar dazu ist irreführend.
- Nicht erneut geprüft: Backup, Aufräumen von Challenges und Sessions, Rate-Limit auf den Auth-Routen, Cookie ohne `maxAge`.

---

## Was gut ist

- **Die Suite ist stabil:** Seit drei Wochen identisch, 1543 Tests grün, Typecheck ohne Fehler, keine neuen Lint-Warnungen.
- **Security-Task und Ideen-Task arbeiten gründlich.** Ihre Aussagen ließen sich am Code bestätigen, und der Security-Bericht hat drei neue berechtigte Punkte gefunden.

---

## Empfehlung

1. **Heute, ohne Code:** Das Repo auf privat stellen und Cloudflare Access vor dev und prod schalten.
2. **Befund 1 als Bug in `delivery/bugs/ready/` anlegen** (`capture-bug`), am besten zusammen mit Befund 2 und 3. Jeder davon ist eine kleine Änderung plus Test.
3. **`next` auf 15.5.29 heben und `images: { unoptimized: true }` setzen.** Danach den normalen Weg: dev, PR, Freigabe durch den Betreiber, `main`.
4. Im selben Zug `SECRET_ENV_VARS` erweitern und `deploy/*.env` in `.gitignore` aufnehmen.
5. Die Ideen erst wieder angehen, wenn 1–3 erledigt sind. Die Testumfang-Wache ist günstiger als die Eichstrecke und sollte zuerst kommen.

## Zusammenfassung

Seit drei Wochen gibt es keine Code-Änderung, und das Quality Gate ist gleichbleibend grün (1543 von 1552 Tests, 9 übersprungen). Mit einem erfundenen Cookie bekommt man weiterhin vollen Zugriff auf prod, auch auf den Chat, der Code ausführt. Das Repo mit diesen Berichten ist weiter öffentlich, und für keinen Sicherheitsbefund liegt ein Bug oder Requirement in `ready/`. Wöchentliche Reviews und Security-Berichte ändern daran nichts. Der nächste Schritt muss vom Betreiber kommen: Repo auf privat stellen, Cloudflare Access einschalten, Bug anlegen.
