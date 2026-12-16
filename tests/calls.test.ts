import { describe, expect, it } from "vitest";
import { formatDuration, historyLabel, shouldOffer } from "@/lib/calls";

describe("Telefonie-Hilfen", () => {
  it("lässt genau eine Seite die Verbindung anbieten", () => {
    const a = "0a000000-0000-0000-0000-000000000000";
    const b = "0b000000-0000-0000-0000-000000000000";
    expect(shouldOffer(a, b)).not.toBe(shouldOffer(b, a));
    expect(shouldOffer(b, a)).toBe(true);
  });
  it("formatiert die Dauer", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(3725)).toBe("1:02:05");
  });
  it("beschreibt Einträge im Verlauf", () => {
    const base = { started_at: "2026-12-16T10:00:00Z" };
    expect(historyLabel({ ...base, outgoing: false, my_state: "verpasst", answered_at: null, ended_at: "2026-12-16T10:01:00Z" })).toEqual({ text: "Verpasst", missed: true });
    expect(historyLabel({ ...base, outgoing: true, my_state: "verlassen", answered_at: null, ended_at: "2026-12-16T10:01:00Z" })).toEqual({ text: "Nicht angenommen", missed: false });
    expect(historyLabel({ ...base, outgoing: true, my_state: "verlassen", answered_at: "2026-12-16T10:00:10Z", ended_at: "2026-12-16T10:02:15Z" }).text).toBe("Ausgehend · 2:05");
    expect(historyLabel({ ...base, outgoing: false, my_state: "abgelehnt", answered_at: null, ended_at: "2026-12-16T10:00:30Z" }).text).toBe("Abgelehnt");
  });
});
