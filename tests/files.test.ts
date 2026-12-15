import { describe, expect, it } from "vitest";
import { fileIcon, isArea, parseTags, previewKind } from "@/lib/files";

describe("Dateien-Hilfen", () => {
  it("erkennt die Vorschau-Art", () => {
    expect(previewKind("image/png", "a.png")).toBe("bild");
    expect(previewKind("application/pdf", "a.pdf")).toBe("pdf");
    expect(previewKind("", "anleitung.PDF")).toBe("pdf");
    expect(previewKind("audio/mpeg", "a.mp3")).toBe("audio");
    expect(previewKind("text/plain; charset=utf-8", "a.txt")).toBe("text");
    expect(previewKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "brief.docx")).toBe("keine");
    expect(previewKind("image/heic", "foto.heic")).toBe("keine");
  });
  it("wählt Symbole", () => {
    expect(fileIcon("application/octet-stream", "liste.xlsx")).toBe("📊");
    expect(fileIcon("image/jpeg", "a.jpg")).toBe("🖼");
  });
  it("zerlegt Schlagwörter", () => {
    expect(parseTags("Licht, ton; Licht , ,Aula")).toEqual(["licht", "ton", "aula"]);
  });
  it("kennt die Bereiche", () => {
    expect(isArea("papierkorb")).toBe(true);
    expect(isArea("anhang")).toBe(false);
  });
});
