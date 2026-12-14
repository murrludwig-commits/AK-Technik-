"use client";

import { useActionState } from "react";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

/**
 * Formular mit Server Action: zeigt Fortschritt, Erfolg und Fehler an.
 * Funktioniert auch ohne JavaScript (normales Absenden).
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel = "Wird gespeichert …",
  children,
  className,
  variant = "primary",
  renderResult,
}: {
  action: Action;
  submitLabel: string;
  pendingLabel?: string;
  children?: React.ReactNode;
  className?: string;
  variant?: "primary" | "secondary" | "danger";
  renderResult?: (result: ActionResult) => React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" } as ActionResult);
  const btnClass = variant === "primary" ? "btn btn--primary" : variant === "danger" ? "btn btn--danger" : "btn";

  return (
    <form action={formAction} className={className ?? "form"} aria-busy={pending}>
      {children}
      <div className="form__actions">
        <button type="submit" className={btnClass} disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
      {state.status !== "idle" && state.message && (
        <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "notice notice--error" : "notice notice--ok"}>
          {state.message}
        </p>
      )}
      {state.status === "ok" && renderResult?.(state)}
    </form>
  );
}
