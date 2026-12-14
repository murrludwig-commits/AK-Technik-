import { STATUS_LABEL, type MemberStatus } from "@/lib/types";
import { Icon } from "./Icon";

const STYLE: Record<MemberStatus, { cls: string; icon: "check" | "alert" | "x" | "user" }> = {
  active: { cls: "chip--ok", icon: "check" },
  pending: { cls: "chip--warn", icon: "alert" },
  blocked: { cls: "chip--error", icon: "x" },
  alumni: { cls: "chip--info", icon: "user" },
};

export function StatusBadge({ status }: { status: MemberStatus }) {
  const s = STYLE[status];
  return (
    <span className={`chip ${s.cls}`}>
      <Icon name={s.icon} size={13} strokeWidth={2.4} />
      {STATUS_LABEL[status]}
    </span>
  );
}
