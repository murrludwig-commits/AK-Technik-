export interface ActionResult {
  status: "idle" | "ok" | "error";
  message?: string;
  /** Zusätzliche Daten für die Anzeige (z. B. ein neuer Einladungslink) */
  data?: Record<string, string>;
}

export const IDLE: ActionResult = { status: "idle" };
export const ok = (message: string, data?: Record<string, string>): ActionResult => ({ status: "ok", message, data });
export const fail = (message: string): ActionResult => ({ status: "error", message });
