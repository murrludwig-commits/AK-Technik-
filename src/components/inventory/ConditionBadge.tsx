import { conditionLabel, conditionTone } from "@/lib/inventory";

const CLASS: Record<string, string> = { ok: "chip--ok", warn: "chip--warn", error: "chip--error", info: "chip--info", neutral: "chip--neutral" };

export function ConditionBadge({ condition }: { condition: string }) {
  return <span className={`chip ${CLASS[conditionTone(condition)] ?? "chip--neutral"}`}>{conditionLabel(condition)}</span>;
}
