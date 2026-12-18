// Kleine, framework-unabhängige Toast-Meldungen.
export type ToastKind = "info" | "success" | "error" | "warning";
export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  action?: { label: string; run: () => void };
}

type Listener = (t: Toast[]) => void;
let toasts: Toast[] = [];
let next = 1;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(toasts);
}

export function toast(text: string, kind: ToastKind = "info", action?: Toast["action"], ms = 4500) {
  const t: Toast = { id: next++, kind, text, action };
  toasts = [...toasts, t];
  emit();
  setTimeout(() => dismissToast(t.id), action ? ms + 3000 : ms);
}

export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function subscribeToasts(l: Listener) {
  listeners.add(l);
  l(toasts);
  return () => {
    listeners.delete(l);
  };
}

/** Fehler verständlich anzeigen. */
export function toastError(err: unknown, prefix = "Fehler") {
  const msg = err instanceof Error ? err.message : String(err);
  toast(`${prefix}: ${msg}`, "error");
  console.error(err);
}
