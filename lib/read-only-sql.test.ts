import { describe, it, expect } from "vitest";
import { checkReadOnlySql, cleanQueryOutput, MAX_QUERY_OUTPUT, readOnlyPsql } from "./read-only-sql";

// req-055: "Der Zugriff auf Datenbanken ist lesend. Eine Abfrage, die Daten
// ändert, wird nicht ausgeführt."

describe("checkReadOnlySql — lässt lesende Abfragen durch", () => {
  it.each([
    "SELECT * FROM baeume LIMIT 10",
    "select count(*) from messwerte;",
    "WITH j AS (SELECT max(ts) FROM werte) SELECT * FROM j",
    "TABLE baeume",
    "SHOW server_version",
    "EXPLAIN SELECT 1",
    "VALUES (1)",
    "  SELECT 1  ;;  ",
  ])("%s", (sql) => {
    const res = checkReadOnlySql(sql);
    expect(res.ok).toBe(true);
  });

  it("entfernt nur das abschließende Semikolon", () => {
    expect(checkReadOnlySql("SELECT 1;")).toEqual({ ok: true, sql: "SELECT 1" });
  });
});

describe("checkReadOnlySql — weist alles ab, was etwas ändern könnte", () => {
  it.each([
    ["DELETE FROM baeume", /nur lesende/],
    ["UPDATE baeume SET name = 'x'", /nur lesende/],
    ["INSERT INTO baeume VALUES (1)", /nur lesende/],
    ["DROP TABLE baeume", /nur lesende/],
    ["TRUNCATE baeume", /nur lesende/],
    ["COPY baeume TO '/tmp/x'", /nur lesende/],
    ["SET default_transaction_read_only = off", /nur lesende/],
    ["COMMIT", /nur lesende/],
    ["SELECT 1; DELETE FROM baeume", /EINE Anweisung/],
    ["SELECT 1; COMMIT; DELETE FROM baeume", /EINE Anweisung/],
    ["/* harmlos */ DELETE FROM baeume", /Kommentar/],
    ["-- x\nDELETE FROM baeume", /Kommentar/],
    ["SELECT pg_terminate_backend(123)", /pg_terminate_backend/],
    ["SELECT pg_reload_conf()", /pg_reload_conf/],
    ["SELECT set_config('default_transaction_read_only', 'off', false)", /set_config/],
    ["SELECT lo_export(1, '/tmp/x')", /lo_export/],
    ["SELECT * FROM dblink('host=x', 'DELETE FROM y') AS t(a int)", /dblink/],
    ["SELECT pg_sleep(600)", /pg_sleep/],
    ["", /leer/],
  ])("%s", (sql, reason) => {
    const res = checkReadOnlySql(sql);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(reason);
  });
});

describe("readOnlyPsql — ausgeführt in einer lesenden Transaktion", () => {
  it("rahmt die Abfrage in BEGIN READ ONLY … ROLLBACK, mit Zeitgrenze", () => {
    const cmd = readOnlyPsql("lgt", "lgt", "SELECT 1");
    expect(cmd[0]).toBe("psql");
    const statements = cmd.filter((_, i) => cmd[i - 1] === "-c");
    expect(statements).toEqual([
      "BEGIN READ ONLY",
      "SET LOCAL statement_timeout = '4s'",
      "SELECT 1",
      "ROLLBACK",
    ]);
    // Bricht nach dem ersten Fehler ab, statt danach weiterzumachen.
    expect(cmd.join(" ")).toContain("-v ON_ERROR_STOP=1");
  });

  it("schaltet den Pager ab – mit TTY wartete psql sonst ewig und hielt die Transaktion offen", () => {
    // Am 09.12. hingen so in mitdenka-dev ~200 Verbindungen „idle in transaction“,
    // bis die Datenbank keine Clients mehr annahm.
    const cmd = readOnlyPsql("lgt", "lgt", "SELECT 1");
    expect(cmd.join(" ")).toContain("-P pager=off");
  });
});

describe("cleanQueryOutput", () => {
  it("lässt die Statuszeilen der Transaktion weg", () => {
    expect(cleanQueryOutput("BEGIN\r\nSET\r\n id \r\n----\r\n  1\r\n(1 row)\r\n\r\nROLLBACK\r\n")).toBe(
      " id \n----\n  1\n(1 row)",
    );
  });

  it("kürzt eine zu lange Ausgabe mit Hinweis", () => {
    const out = cleanQueryOutput("x".repeat(MAX_QUERY_OUTPUT + 10));
    expect(out.length).toBeLessThan(MAX_QUERY_OUTPUT + 100);
    expect(out).toMatch(/gekürzt/);
  });
});
