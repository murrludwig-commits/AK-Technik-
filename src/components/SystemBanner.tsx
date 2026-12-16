import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getSystemState } from "@/lib/system-state";

/** Hinweis für Owner und Admins, solange Wartungs- oder Notfallmodus aktiv ist oder Funktionen abgeschaltet sind. */
export async function SystemBanner() {
  const user = await getCurrentUser();
  if (!user) return null;
  const s = await getSystemState();
  if (!s) return null;
  const parts: string[] = [];
  if (s.emergency) parts.push("NOTFALLMODUS aktiv – nur Owner und Admins können die App nutzen");
  else if (s.maintenance) parts.push("Wartungsmodus aktiv – nur Owner und Admins können die App nutzen");
  if (s.disabled.length > 0) parts.push(`Abgeschaltet: ${s.disabled.map((d) => d.label).join(", ")}`);
  if (parts.length === 0) return null;
  return (
    <div role="status" className={`notice ${s.emergency ? "notice--error" : "notice--warn"} no-print`} style={{ margin: "12px 16px 0", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
      <span>{parts.join(" · ")}</span>
      {(user.isOwner || user.permissions.has("system.view")) && <Link href="/system/steuerung">Systemsteuerung</Link>}
    </div>
  );
}
