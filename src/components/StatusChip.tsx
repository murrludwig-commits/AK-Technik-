import type { HealthStatus } from "@/lib/health";
import { Icon } from "./Icon";

const MAP: Record<HealthStatus, { cls: string; label: string; icon: "check" | "x" | "alert" }> = {
  ok: { cls: "chip--ok", label: "Online", icon: "check" },
  error: { cls: "chip--error", label: "Störung", icon: "x" },
  unconfigured: { cls: "chip--warn", label: "Nicht eingerichtet", icon: "alert" },
};

/** Statusanzeige – immer mit Symbol und Text, nie nur Farbe. */
export function StatusChip({ status }: { status: HealthStatus }) {
  const s = MAP[status];
  return (
    <span className={`chip ${s.cls}`}>
      <Icon name={s.icon} size={14} strokeWidth={2.4} />
      {s.label}
    </span>
  );
}
