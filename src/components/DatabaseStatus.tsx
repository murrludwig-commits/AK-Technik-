import { connection } from "next/server";
import { checkSupabase } from "@/lib/health";
import { StatusChip } from "./StatusChip";

const timeFmt = new Intl.DateTimeFormat("de-DE", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Europe/Berlin",
});

/** Live-Prüfung der Datenbank bei jedem Aufruf (nicht vorgerendert). */
export async function DatabaseStatus({ detailed = false }: { detailed?: boolean }) {
  await connection();
  const h = await checkSupabase();

  return (
    <>
      <div className="list__row" style={{ borderBottom: detailed ? undefined : 0 }}>
        <span>Datenbank</span>
        <StatusChip status={h.status} />
      </div>
      <p className="text-soft" style={{ margin: 0, fontSize: 14 }} role="status">
        {h.message}
      </p>
      {detailed && (
        <dl className="dl">
          <div>
            <dt>Antwortzeit</dt>
            <dd>{h.latencyMs !== null ? `${h.latencyMs} ms` : "–"}</dd>
          </div>
          <div>
            <dt>Zeit laut Datenbank</dt>
            <dd>{h.dbTime ? timeFmt.format(new Date(h.dbTime)) : "–"}</dd>
          </div>
          <div>
            <dt>Schema-Version</dt>
            <dd>{h.schemaVersion ?? "–"}</dd>
          </div>
        </dl>
      )}
    </>
  );
}

export function DatabaseStatusFallback() {
  return (
    <div aria-busy="true" aria-label="Datenbank wird geprüft" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="skeleton" style={{ width: "60%" }} />
      <div className="skeleton" style={{ width: "40%" }} />
    </div>
  );
}
