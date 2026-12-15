import { describe, expect, it } from "vitest";
import { attachmentKind, baseMime, formatSize, isAllowedMime, mentionQuery, safeFileName } from "@/lib/chat";

describe("Chat-Hilfen", () => {
  it("erkennt erlaubte Dateiarten, auch mit Parametern", () => {
    expect(isAllowedMime("audio/webm;codecs=opus")).toBe(true);
    expect(baseMime("Audio/WebM; codecs=opus")).toBe("audio/webm");
    expect(isAllowedMime("application/x-msdownload")).toBe(false);
    expect(isAllowedMime("text/html")).toBe(false);
  });

  it("macht Dateinamen sicher", () => {
    expect(safeFileName("Bühnenplan Aula (final).pdf")).toBe("Buhnenplan_Aula_final_.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("etc_passwd");
    expect(safeFileName("???")).toBe("datei");
  });

  it("ordnet Anhänge zu", () => {
    expect(attachmentKind("image/png")).toBe("bild");
    expect(attachmentKind("image/heic")).toBe("datei");
    expect(attachmentKind("audio/mp4")).toBe("audio");
    expect(attachmentKind("application/pdf")).toBe("datei");
  });

  it("formatiert Größen", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(3.5 * 1024 * 1024)).toBe("3,5 MB");
  });

  it("findet angefangene Erwähnungen", () => {
    expect(mentionQuery("Hallo @Mi", 9)).toBe("Mi");
    expect(mentionQuery("Hallo @", 7)).toBe("");
    expect(mentionQuery("mail@test", 9)).toBeNull();
    expect(mentionQuery("Hallo", 5)).toBeNull();
  });
});
