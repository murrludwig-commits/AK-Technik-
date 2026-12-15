import { describe, expect, it } from "vitest";
import { columnFor, formatMinutes, isOverdue, isTaskStatus, taskStatusLabel } from "@/lib/tasks";

describe("Aufgaben-Hilfen", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");

  it("erkennt überfällige Aufgaben nur, wenn sie nicht erledigt sind", () => {
    expect(isOverdue({ due_at: "2026-12-14T12:00:00Z", status: "offen" }, now)).toBe(true);
    expect(isOverdue({ due_at: "2026-12-14T12:00:00Z", status: "erledigt" }, now)).toBe(false);
    expect(isOverdue({ due_at: "2026-12-14T12:00:00Z", status: "abgebrochen" }, now)).toBe(false);
    expect(isOverdue({ due_at: "2026-12-16T12:00:00Z", status: "offen" }, now)).toBe(false);
    expect(isOverdue({ due_at: null, status: "offen" }, now)).toBe(false);
  });

  it("ordnet Status den Kanban-Spalten zu", () => {
    expect(columnFor("neu")).toBe("offen");
    expect(columnFor("pausiert")).toBe("in_bearbeitung");
    expect(columnFor("wartet")).toBe("wartet");
    expect(columnFor("abgebrochen")).toBeNull();
  });

  it("formatiert Minuten lesbar", () => {
    expect(formatMinutes(30)).toBe("30 min");
    expect(formatMinutes(90)).toBe("1 h 30 min");
    expect(formatMinutes(120)).toBe("2 h");
  });

  it("prüft Status und Beschriftungen", () => {
    expect(isTaskStatus("wartet")).toBe(true);
    expect(isTaskStatus("fertig")).toBe(false);
    expect(taskStatusLabel("wartet")).toBe("Wartet auf Rückmeldung");
  });
});
