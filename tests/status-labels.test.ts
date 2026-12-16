import { afterEach, describe, expect, it } from "vitest";
import { orderStatusText, statusLabel } from "@/lib/orders";
import { applyStatusCatalog, customStatusesFor } from "@/lib/status-labels";
import { taskStatusLabel, taskStatusText } from "@/lib/tasks";

afterEach(() => applyStatusCatalog({}, []));

describe("Eigene Statusnamen", () => {
  it("nutzt Standardnamen ohne Anpassung", () => {
    expect(statusLabel("offen")).toBe("Offen");
    expect(taskStatusLabel("wartet")).toBe("Wartet auf Rückmeldung");
  });
  it("zeigt umbenannte Status", () => {
    applyStatusCatalog({ "order:offen": "Angefragt", "task:wartet": "Wartet" }, []);
    expect(statusLabel("offen")).toBe("Angefragt");
    expect(taskStatusLabel("wartet")).toBe("Wartet");
    expect(statusLabel("planung")).toBe("Planung");
  });
  it("zeigt Zusatzstatus nur, solange der Grundstatus passt", () => {
    applyStatusCatalog({}, [{ id: "c1", entity: "order", label: "Wartet auf Hausmeister", base: "planung", active: true },
                            { id: "c2", entity: "task", label: "Bei Lehrkraft", base: "wartet", active: false }]);
    expect(orderStatusText("planung", "c1")).toBe("Wartet auf Hausmeister");
    expect(orderStatusText("freigegeben", "c1")).toBe("Freigegeben");
    expect(taskStatusText("wartet", "c2")).toBe("Bei Lehrkraft");
    expect(customStatusesFor("task").length).toBe(0);
    expect(customStatusesFor("task", false).length).toBe(1);
  });
});
