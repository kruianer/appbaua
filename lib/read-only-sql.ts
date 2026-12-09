// Die Datenbank-Abfrage des Systemblicks (req-055) ist lesend — "Eine Abfrage,
// die Daten ändert, wird nicht ausgeführt." Drei Schichten, jede für sich
// schon ausreichend für den Normalfall, zusammen auch gegen Umwege:
//
//   1. GENAU EINE Anweisung, und sie beginnt mit einem lesenden Schlüsselwort
//      (SELECT, WITH, TABLE, SHOW, EXPLAIN, VALUES). Kein Semikolon mitten
//      drin — damit lässt sich die Transaktion unten nicht vorzeitig beenden.
//   2. Keine Funktion, die auch in einer lesenden Transaktion etwas bewirkt
//      (eine Verbindung beenden, die Konfiguration neu laden, eine Datei
//      schreiben, ...).
//   3. Ausgeführt wird sie in `BEGIN READ ONLY ... ROLLBACK` (readOnlyPsql):
//      Postgres selbst weist dort jedes INSERT/UPDATE/DELETE/CREATE ab, auch
//      eines, das in einem WITH versteckt ist.

export type SqlCheck = { ok: true; sql: string } | { ok: false; reason: string };

const READ_KEYWORDS = ["select", "with", "table", "show", "explain", "values"];

/**
 * Funktionen, die Postgres auch in einer READ-ONLY-Transaktion ausführt und
 * die trotzdem etwas am laufenden System ändern. Lieber eine zu viel: eine
 * abgewiesene Abfrage kostet eine Umformulierung, eine durchgelassene nicht.
 */
const FORBIDDEN_FUNCTIONS =
  /\b(pg_terminate_backend|pg_cancel_backend|pg_signal_backend|pg_reload_conf|pg_rotate_logfile|pg_logfile_rotate|pg_promote|pg_switch_wal|pg_create_\w+|pg_drop_\w+|pg_replication_\w+|pg_advisory_\w+|pg_try_advisory_\w+|pg_file_\w+|pg_write_\w*|pg_sleep\w*|lo_\w+|dblink\w*|set_config|pg_stat_reset\w*|pg_notify)\s*\(/i;

/** Prüft, ob `raw` als lesende Abfrage ausgeführt werden darf. */
export function checkReadOnlySql(raw: string): SqlCheck {
  const sql = raw.trim().replace(/;+\s*$/, "").trim();
  if (!sql) return { ok: false, reason: "leere Abfrage" };
  if (sql.startsWith("--") || sql.startsWith("/*")) {
    return { ok: false, reason: "die Abfrage muss mit ihrem Schlüsselwort beginnen, nicht mit einem Kommentar" };
  }
  if (sql.includes(";")) {
    return { ok: false, reason: "nur EINE Anweisung, ohne Semikolon in der Mitte" };
  }
  const keyword = (sql.match(/^[a-z]+/i)?.[0] ?? "").toLowerCase();
  if (!READ_KEYWORDS.includes(keyword)) {
    return {
      ok: false,
      reason: `nur lesende Abfragen (${READ_KEYWORDS.map((k) => k.toUpperCase()).join(", ")}) — nicht ${keyword.toUpperCase() || "das"}`,
    };
  }
  const forbidden = sql.match(FORBIDDEN_FUNCTIONS);
  if (forbidden) {
    return { ok: false, reason: `${forbidden[1]}() verändert das laufende System und ist nicht erlaubt` };
  }
  return { ok: true, sql };
}

/** Längste Zeit, die eine Abfrage laufen darf — unter dem Docker-Timeout. */
export const QUERY_TIMEOUT = "4s";

/**
 * Der psql-Aufruf, der eine bereits geprüfte Abfrage lesend ausführt. Jede
 * `-c` geht als eigene Anweisung an den Server; ON_ERROR_STOP bricht nach der
 * ersten fehlgeschlagenen ab, -X ignoriert eine ~/.psqlrc im Container.
 * pager=off ist Pflicht: docker exec läuft mit TTY, und eine lange Ausgabe
 * öffnete sonst einen Pager, der nie endet — die Verbindung blieb „idle in
 * transaction“ stehen, bis die Datenbank keine Clients mehr annahm.
 */
export function readOnlyPsql(user: string, database: string, sql: string): string[] {
  return [
    "psql",
    "-X",
    "-P",
    "pager=off",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    user,
    "-d",
    database,
    "-c",
    "BEGIN READ ONLY",
    "-c",
    `SET LOCAL statement_timeout = '${QUERY_TIMEOUT}'`,
    "-c",
    sql,
    "-c",
    "ROLLBACK",
  ];
}

/** Wie viel Ausgabe eine Abfrage höchstens zurückgibt. */
export const MAX_QUERY_OUTPUT = 20_000;

/**
 * psql meldet BEGIN, SET und ROLLBACK mit je einer Statuszeile — die gehören
 * nicht zur Antwort. Zu lange Ausgaben werden gekürzt, mit Hinweis.
 */
export function cleanQueryOutput(output: string): string {
  const lines = output
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => !/^(BEGIN|SET|ROLLBACK)$/.test(line.trim()));
  // Nur Leerzeilen am Rand weg — die Einrückung der ersten Tabellenzeile
  // gehört zur Ausrichtung der Spalten.
  const text = lines.join("\n").replace(/^\s*\n/, "").trimEnd();
  if (text.length <= MAX_QUERY_OUTPUT) return text;
  return `${text.slice(0, MAX_QUERY_OUTPUT)}\n… (gekürzt — schränke die Abfrage ein, z.B. mit LIMIT)`;
}
