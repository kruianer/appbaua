import { toActivityLine, toolResultText } from "./claude-events";
import { SYSTEM_LOOK_COMMAND } from "./system-look";

// Was der Worker beim Nachsehen erfahren hat (req-055 AC7), für den Verlauf.
//
// Claude ruft `systemblick` über sein Bash-Werkzeug auf. Im Ereignisstrom des
// Laufs (stream-json) steht dafür erst ein tool_use mit dem Kommando, später
// ein tool_result mit derselben Kennung und der Antwort. Diese Spur fügt beides
// zusammen — ohne dass Claude selbst an den Verlauf denken muss, und auch dann,
// wenn es das Ergebnis in seiner Antwort nicht erwähnt.

/** Wie lang eine Zeile im Verlauf höchstens wird. */
export const TRAIL_LINE_MAX = 400;

/** Wie viele Zeilen ein Lauf höchstens beiträgt; der Rest wird gezählt. */
export const TRAIL_MAX_ENTRIES = 20;

/** Womit eine solche Zeile im Verlauf beginnt. */
export const TRAIL_PREFIX = "Systemblick";

type Block = {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  input?: unknown;
  tool_use_id?: unknown;
  content?: unknown;
  is_error?: unknown;
};

function blocks(event: unknown): Block[] {
  const content = (event as { message?: { content?: unknown } } | null)?.message?.content;
  return Array.isArray(content) ? (content as Block[]) : [];
}

const COMMAND = new RegExp(`(^|[\\s;&|(])${SYSTEM_LOOK_COMMAND}(\\s|$)`);

export type SystemLookTrail = {
  /** Jede rohe Zeile des Ereignisstroms (runClaude onEvent). */
  onEvent(line: string): void;
  /** Die Zeilen für den Verlauf, in der Reihenfolge der Aufrufe. */
  lines(): string[];
};

export function createSystemLookTrail(): SystemLookTrail {
  const pending = new Map<string, string>();
  const done: string[] = [];
  let dropped = 0;

  return {
    onEvent(line) {
      const raw = line.trim();
      if (!raw.startsWith("{")) return;
      let event: unknown;
      try {
        event = JSON.parse(raw);
      } catch {
        return;
      }
      const type = (event as { type?: unknown }).type;
      for (const block of blocks(event)) {
        if (type === "assistant" && block.type === "tool_use" && typeof block.id === "string") {
          const command = (block.input as { command?: unknown } | null)?.command;
          if (typeof command === "string" && COMMAND.test(command)) {
            pending.set(block.id, command.trim());
          }
        } else if (
          type === "user" &&
          block.type === "tool_result" &&
          typeof block.tool_use_id === "string" &&
          pending.has(block.tool_use_id)
        ) {
          const command = pending.get(block.tool_use_id)!;
          pending.delete(block.tool_use_id);
          if (done.length >= TRAIL_MAX_ENTRIES) {
            dropped += 1;
            continue;
          }
          const answer = toolResultText(block.content).trim() || "(keine Ausgabe)";
          const failed = block.is_error === true ? " (fehlgeschlagen)" : "";
          done.push(
            toActivityLine(`${TRAIL_PREFIX}: ${command}${failed} → ${answer}`, TRAIL_LINE_MAX),
          );
        }
      }
    },
    lines() {
      return dropped > 0
        ? [...done, `${TRAIL_PREFIX}: … und ${dropped} weitere Male nachgesehen`]
        : [...done];
    },
  };
}
