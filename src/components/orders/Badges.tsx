import { TONE_CLASS, orderStatusText, priorityLabel, priorityTone, statusTone } from "@/lib/orders";

export function StatusChip({ status, customId }: { status: string; customId?: string | null }) {
  return <span className={`chip ${TONE_CLASS[statusTone(status)]}`}>{orderStatusText(status, customId)}</span>;
}

export function PriorityChip({ priority }: { priority: string }) {
  return <span className={`chip ${TONE_CLASS[priorityTone(priority)]}`}>{priorityLabel(priority)}</span>;
}
