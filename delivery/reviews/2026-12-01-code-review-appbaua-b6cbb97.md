---
type: code-review
repo: AppBaua
commit: b6cbb97
date: 2026-12-01
---

# Code-Review: AppBaua (b6cbb97)

Automatisch erstellt vom appbaua-Worker am 2026-12-01.

---
type: code-review
repo: appbaua
commit: b6cbb97
date: 2026-12-01
---

# Code-Review appbaua (Branch `dev`, Stand b6cbb97)

Vorheriger Bericht: [delivery/reviews/2026-11-17-code-review-appbaua-da677d6.md](delivery/reviews/2026-11-17-code-review-appbaua-da677d6.md).

**Zum vierten Mal in Folge hat sich kein Code geändert.** Seit dem letzten Bericht ist nur ein Commit dazugekommen, `b6cbb97`, und das ist der Review-Bericht vom 17.11. selbst. Der letzte Commit, der Code ändert, ist weiterhin `b84574a` (bug-042) vom 27.10.2026. Einen Diff gibt es also nicht. Stattdessen habe ich das Quality Gate erneut laufen lassen und im Code nachgesehen, ob die offenen Befunde noch bestehen. Ich habe keinen Code geändert und nichts committet oder gepusht.

**Quality Gate (in dieser Sitzung ausgeführt):**

- `NODE_ENV=test npx vitest run`: **1543 von 1552 grün**, 9 übersprungen, 98 Testdateien. Unverändert.
- `npm run typecheck`: keine Fehler.
- `npm run lint`: dieselben 5 Warnungen wie bisher (`react-hooks/exhaustive-deps`).
- `npm audit`: **1 critical, 4 high**, unverändert. `next` 15.5.29 ist im erlaubten Bereich `^15.5.21` verfügbar.
- `origin/dev` ist **13 Commits** vor `origin/main`. `main` steht seit dem 23.10.2026 still. Von diesen 13 Commits würde für prod nur bug-042 etwas ändern.

---

## Neu: Der Worker hat zwei Wochen lang nichts abgelegt

Bis zum 17.11. hat der Worker regelmäßig Ergebnisse auf `dev` abgelegt: montags ein Review, dienstags einen Security-Bericht, mittwochs oder donnerstags eine Idee. Nach `b6cbb97` vom **17.11.** gibt es bis heute (01.12.) **keinen einzigen Worker-Commit mehr**. Es fehlen:

- die Security-Berichte vom 18.11. und 25.11. Der neueste in `delivery/security/` ist vom 11.11. Weil jeder bisherige Bericht Befunde hatte, hätte jeder Lauf auch eine Datei erzeugt.
- die Ideen vom 19.11. und 26.11. Laut CLAUDE.md ist eine Idee pro Tag vorgesehen, tatsächlich kam bisher etwa eine pro Woche.
- das Review vom 24.11.

Mit dem Repo allein kann ich nicht klären, warum. Möglich sind der Hauptschalter, ein inaktiv gestelltes Repo, abgelaufene Zugangsdaten oder ein gestoppter Worker-Container. **Empfehlung:** Im Verlauf (Run-Log) der Worker-App und in der Zustandsübersicht nachsehen, ob die Läufe gestartet sind und woran sie gescheitert sind. Dass heute wieder ein Review läuft, spricht dafür, dass der Worker wieder arbeitet. Falls die Pause gewollt war, ist nichts zu tun.

---

## Kritisch: weiterhin offen, im Code geprüft

### 1. Ein erfundenes Session-Cookie gibt vollen Zugriff

`middleware.ts:38` prüft weiterhin nur, ob überhaupt ein Cookie gesetzt ist: `Boolean(request.cookies.get(SESSION_COOKIE)?.value)`. Ob die Sitzung gültig ist, prüfen nur `app/api/auth/backup-codes`, `app/api/auth/invitations` und `app/api/auth/me` über `currentUser()`. Die Fach-APIs und das App-Layout prüfen es nicht. Der Kommentar in `middleware.ts:4-12` behauptet weiter eine zweite Prüfung, die es nicht gibt. Der Security-Bericht vom 11.11. hat die Lücke live auf dev und prod nachgewiesen, und das Repo ist laut diesem Bericht öffentlich.

In `delivery/bugs/ready/`, `delivery/requirements/ready/` und `delivery/feedback/ready/` liegt **weiterhin nichts**. Das stelle ich zum fünften Mal fest. Solange dort nichts liegt, arbeitet der Worker diesen Befund nicht ab.

### 2. Bei der Registrierung wird mit der Credential-ID aus dem Request angemeldet

`lib/auth-finish-registration.ts:26` ruft `getAuthStore().getCredential(response.id)` auf, und `response.id` kommt aus dem Request-Body. Die Anmeldung sollte die ID verwenden, die `finishRegistration` geprüft hat. Unverändert.

### 3. Im selben Repo können mehrere Chat-Züge gleichzeitig laufen

`app/api/chat/[repoId]/messages/route.ts:42` ruft `void startChatTurn(repo, content)` auf, ohne `isChatTurnRunning` zu prüfen, obwohl die Funktion in derselben Datei importiert ist. `startChatTurn` selbst (`lib/chat-session-manager.ts:305-320`) hat ebenfalls keine Sperre: Ein zweiter Aufruf überschreibt einfach den Eintrag in `runningTurns`. Dann arbeiten zwei Claude-Prozesse gleichzeitig in derselben Arbeitskopie, und der erste Zug gilt nicht mehr als laufend. Lösung: vorher prüfen, bei laufendem Zug 409 zurückgeben, dazu ein Test.

### 4. Container-Neustart ohne Berechtigungsprüfung, Health-Agent ohne Anmeldung

Unverändert. Siehe Security-Bericht vom 11.11., Finding 3.

---

## Wichtig: unverändert

- **`npm audit`: 1 critical, 4 high.** `next` auf 15.5.29 heben und in `next.config.ts` `images: { unoptimized: true }` setzen. Das ist weiterhin die kleinste Änderung, die etwas bewirkt.
- **`lib/redact.ts:41`:** `SECRET_ENV_VARS` enthält nur `GITHUB_TOKEN`, `GH_TOKEN` und `TELEGRAM_BOT_TOKEN`. Es fehlen `WATCHDOG_TOKEN`, `PGPASSWORD` und `CLOUDFLARE_TUNNEL_TOKEN`.
- **`.gitignore`:** `deploy/*.env` steht weiterhin nicht darin.
- Chat-Arbeitskopie: holt keine Änderungen von `origin` nach. `checkout -B` mit `keepLocalWork` kann ungepushte Commits verwerfen.
- Die Liste der Chat-Schritte wächst unbegrenzt, und der Datei-Store schützt nicht gegen gleichzeitiges Schreiben.
- Der Favicon-Abruf hat kein Timeout, und ein Fehler wird 24 Stunden gecacht.
- Die Repo-Auswahl im Chat lässt sich nicht mit der Tastatur bedienen.

## Kleinere Punkte (unverändert)

- `components/Chat.tsx`, `send()`: `res.ok` wird nicht geprüft.
- Die Favicon-Route setzt kein `X-Content-Type-Options: nosniff`.
- `lib/review-report.ts` setzt jedem Bericht einen zweiten Kopf voran.
- bug-042: Zwei der vier `minWidth: 0` haben keine Wirkung, und der Kommentar dazu ist irreführend.

---

## Was gut ist

- **Die Suite ist seit vier Wochen stabil:** 1543 Tests grün, Typecheck ohne Fehler, keine neuen Lint-Warnungen. Wenn die Befunde angegangen werden, steht ein verlässliches Sicherheitsnetz bereit.

---

## Empfehlung

1. **Worker-Pause klären:** Im Run-Log nachsehen, warum vom 17.11. bis heute nichts abgelegt wurde.
2. **Ohne Code, sofort:** Das Repo auf privat stellen und Cloudflare Access vor `dev.appbaua.com` und `app.appbaua.com` schalten.
3. **Befunde 1 bis 3 als Bugs in `delivery/bugs/ready/` anlegen** (Skill `capture-bug`). Jeder davon ist eine kleine Änderung plus Repro-Test.
4. **`next` 15.5.29, `images: { unoptimized: true }`, `SECRET_ENV_VARS` erweitern, `deploy/*.env` in `.gitignore`** als ein Requirement. Danach der normale Weg: dev, Abnahme durch den Betreiber, PR nach `main`.
5. Ideen erst wieder angehen, wenn 2 bis 4 erledigt sind. In `delivery/idea/` liegen **19 offene Ideen**, `delivery/idea/done/` ist leer.

## Zusammenfassung

Kein Code-Diff seit dem 27.10. Das Quality Gate ist gleichbleibend grün (1543 von 1552 Tests, 9 übersprungen). Neu ist nur, dass der Worker vom 17.11. bis heute weder Security-Berichte noch Ideen noch Reviews abgelegt hat. Das sollte der Betreiber im Run-Log klären. Die kritischen Befunde bestehen unverändert: Mit einem erfundenen Cookie hat man vollen Zugriff auf prod, und Chat-Züge im selben Repo können gleichzeitig laufen. Für keinen davon liegt ein Bug oder Requirement in `ready/`. Der nächste Schritt muss vom Betreiber kommen.
