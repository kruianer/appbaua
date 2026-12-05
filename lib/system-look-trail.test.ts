import { describe, it, expect } from "vitest";
import { createSystemLookTrail, TRAIL_LINE_MAX, TRAIL_MAX_ENTRIES } from "./system-look-trail";

// req-055 AC7: was der Worker beim Nachsehen erfahren hat, steht im Verlauf.

const toolUse = (id: string, command: string, name = "Bash") =>
  JSON.stringify({
    type: "assistant",
    message: { content: [{ type: "tool_use", id, name, input: { command } }] },
  });

const toolResult = (id: string, content: unknown, isError = false) =>
  JSON.stringify({
    type: "user",
    message: {
      content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }],
    },
  });

describe("createSystemLookTrail", () => {
  it("AC7: verbindet den Aufruf mit seiner Antwort zu einer Zeile", () => {
    const trail = createSystemLookTrail();
    trail.onEvent(toolUse("t1", "systemblick speicher"));
    trail.onEvent(
      toolResult("t1", "Speicher der Dienste, zusammen 1500 MB:\nlgt-prod-db  1200 MB  CPU 10.0 %"),
    );
    expect(trail.lines()).toEqual([
      "Systemblick: systemblick speicher → Speicher der Dienste, zusammen 1500 MB: lgt-prod-db 1200 MB CPU 10.0 %",
    ]);
  });

  it("liest auch die Listenform einer Antwort und kennzeichnet einen Fehlschlag", () => {
    const trail = createSystemLookTrail();
    trail.onEvent(toolUse("t1", "systemblick meldungen lgt-prod-app 20"));
    trail.onEvent(toolResult("t1", [{ type: "text", text: "Überwachungsdienst: fetch failed" }], true));
    expect(trail.lines()).toEqual([
      "Systemblick: systemblick meldungen lgt-prod-app 20 (fehlgeschlagen) → Überwachungsdienst: fetch failed",
    ]);
  });

  it("erkennt das Kommando auch mitten in einer Befehlszeile", () => {
    const trail = createSystemLookTrail();
    trail.onEvent(toolUse("t1", "cd /tmp && systemblick dienste | head"));
    trail.onEvent(toolResult("t1", "3 von 4 Diensten laufen"));
    expect(trail.lines()).toHaveLength(1);
  });

  it("übergeht alle anderen Werkzeuge und Befehle", () => {
    const trail = createSystemLookTrail();
    trail.onEvent(toolUse("t1", "npm test"));
    trail.onEvent(toolResult("t1", "ok"));
    trail.onEvent(toolUse("t2", "grep systemblicken README.md"));
    trail.onEvent(toolResult("t2", "x"));
    trail.onEvent(
      JSON.stringify({
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "t3", name: "Read", input: { file_path: "a" } }] },
      }),
    );
    trail.onEvent(toolResult("t3", "inhalt"));
    trail.onEvent("kein json");
    trail.onEvent("");
    expect(trail.lines()).toEqual([]);
  });

  it("hält eine Zeile kurz", () => {
    const trail = createSystemLookTrail();
    trail.onEvent(toolUse("t1", "systemblick meldungen a 500"));
    trail.onEvent(toolResult("t1", "x".repeat(5000)));
    expect(trail.lines()[0].length).toBeLessThanOrEqual(TRAIL_LINE_MAX);
  });

  it("begrenzt die Zahl der Zeilen und zählt den Rest", () => {
    const trail = createSystemLookTrail();
    for (let i = 0; i < TRAIL_MAX_ENTRIES + 3; i++) {
      trail.onEvent(toolUse(`t${i}`, "systemblick dienste"));
      trail.onEvent(toolResult(`t${i}`, "ok"));
    }
    const lines = trail.lines();
    expect(lines).toHaveLength(TRAIL_MAX_ENTRIES + 1);
    expect(lines.at(-1)).toBe("Systemblick: … und 3 weitere Male nachgesehen");
  });
});
