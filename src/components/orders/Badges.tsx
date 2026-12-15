import { TONE_CLASS, priorityLabel, priorityTone, statusLabel, statusTone } from "@/lib/orders";

export function StatusChip({ status }: { status: string }) {
  return <span className={`chip ${TONE_CLASS[statusTone(status)]}`}>{statusLabel(status)}</span>;
}

export function PriorityChip({ priority }: { priority: string }) {
  return <span className={`chip ${TONE_CLASS[priorityTone(priority)]}`}>{priorityLabel(priority)}</span>;
}
