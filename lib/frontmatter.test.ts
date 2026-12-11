import { describe, expect, it } from "vitest";
import { frontmatterValue } from "./frontmatter";

describe("frontmatterValue", () => {
  it("liest den Status einer Handbuchseite", () => {
    const page = `---\ntitle: Bestellen\nstatus: ready\nscreens: [karte]\n---\n\n# Bestellen\n`;
    expect(frontmatterValue(page, "status")).toBe("ready");
    expect(frontmatterValue(page, "title")).toBe("Bestellen");
  });

  it("gibt null, wenn das Feld oder das Frontmatter fehlt", () => {
    expect(frontmatterValue(`---\nstatus: draft\n---\n`, "titel")).toBeNull();
    expect(frontmatterValue("# ohne Frontmatter", "status")).toBeNull();
    expect(frontmatterValue(`---\nstatus:\n---\n`, "status")).toBeNull();
  });

  it("nimmt Anführungszeichen weg", () => {
    expect(frontmatterValue(`---\ntitle: "Mein Titel"\n---\n`, "title")).toBe("Mein Titel");
    expect(frontmatterValue(`---\ntitle: 'Annas Seite'\n---\n`, "title")).toBe("Annas Seite");
  });

  it("liest auch bei CRLF-Zeilenenden", () => {
    expect(frontmatterValue(`---\r\nstatus: draft\r\n---\r\n`, "status")).toBe("draft");
  });
});
