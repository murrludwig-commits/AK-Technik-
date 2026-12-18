// Wiederverwendbare Oberflächenbausteine.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, WifiOff, X, XCircle } from "lucide-react";
import { dismissToast, subscribeToasts, type Toast } from "../lib/toast";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        {icon && (
          <div className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-600 to-brand-600 text-white shadow-lg shadow-brand-700/25">
            {icon}
          </div>
        )}
        <div>
          <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && <div className="text-brand-500">{icon}</div>}
      <h3 className="text-lg font-semibold">{title}</h3>
      {text && <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">{text}</p>}
      {action}
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition",
          checked ? "bg-brand-600" : "bg-slate-300 dark:bg-white/15",
        )}
      >
        <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-white/5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx("tab inline-flex items-center gap-1.5", size === "sm" && "px-2 py-1 text-xs", value === o.value && "tab-active")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={cx(
          "card flex max-h-[92vh] w-full animate-pop flex-col rounded-b-none sm:rounded-2xl",
          wide ? "sm:max-w-4xl" : "sm:max-w-lg",
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-white/10">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 safe-bottom dark:border-white/10">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- Bestätigungsdialog als Promise ----------

interface ConfirmOpts {
  title: string;
  text?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  input?: { label: string; type?: string; placeholder?: string; initial?: string };
}
type ConfirmFn = (o: ConfirmOpts) => Promise<string | boolean | null>;
const ConfirmCtx = createContext<ConfirmFn>(async () => null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: string | boolean | null) => void }) | null>(null);
  const [value, setValue] = useState("");
  const confirm = useCallback<ConfirmFn>(
    (o) =>
      new Promise((resolve) => {
        setValue(o.input?.initial ?? "");
        setState({ ...o, resolve });
      }),
    [],
  );
  const close = (v: string | boolean | null) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(null)}
        title={state?.title ?? ""}
        footer={
          <>
            <button className="btn-secondary" onClick={() => close(null)}>
              Abbrechen
            </button>
            <button
              className={state?.danger ? "btn-danger" : "btn-primary"}
              onClick={() => close(state?.input ? value : true)}
              disabled={!!state?.input && !value.trim()}
            >
              {state?.confirmLabel ?? "OK"}
            </button>
          </>
        }
      >
        {state?.text && <div className="text-sm text-slate-600 dark:text-slate-300">{state.text}</div>}
        {state?.input && (
          <Field label={state.input.label} className="mt-3">
            <input
              autoFocus
              className="input"
              type={state.input.type ?? "text"}
              placeholder={state.input.placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && value.trim() && close(value)}
            />
          </Field>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useConfirm() {
  return useContext(ConfirmCtx);
}

// ---------- Toasts ----------

export function Toaster() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setList), []);
  const icon = { info: <Info size={18} />, success: <CheckCircle2 size={18} />, error: <XCircle size={18} />, warning: <AlertTriangle size={18} /> };
  const color = {
    info: "text-navy-500",
    success: "text-emerald-500",
    error: "text-red-500",
    warning: "text-amber-500",
  };
  return (
    <div className="pointer-events-none fixed right-3 bottom-20 z-[60] flex w-[min(92vw,380px)] flex-col gap-2 md:bottom-4" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="card pointer-events-auto flex animate-fade-in items-start gap-3 p-3 shadow-lg">
          <span className={color[t.kind]}>{icon[t.kind]}</span>
          <span className="flex-1 text-sm">{t.text}</span>
          {t.action && (
            <button
              className="text-sm font-semibold text-brand-600 dark:text-brand-300"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="text-slate-400 hover:text-slate-600" onClick={() => dismissToast(t.id)} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------- Hinweise ----------

export function Notice({ kind = "info", children, className }: { kind?: "info" | "warning" | "offline" | "unavailable"; children: ReactNode; className?: string }) {
  const styles = {
    info: "border-navy-200 bg-navy-50 text-navy-800 dark:border-navy-700/50 dark:bg-navy-800/40 dark:text-navy-100",
    warning: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200",
    offline: "border-slate-300 bg-slate-100 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
    unavailable: "border-dashed border-slate-300 bg-slate-50 text-slate-600 dark:border-white/15 dark:bg-white/[0.03] dark:text-slate-400",
  };
  const icon = { info: <Info size={16} />, warning: <AlertTriangle size={16} />, offline: <WifiOff size={16} />, unavailable: <Info size={16} /> };
  return (
    <div className={cx("flex items-start gap-2 rounded-xl border px-3 py-2 text-sm", styles[kind], className)}>
      <span className="mt-0.5 shrink-0">{icon[kind]}</span>
      <div>{children}</div>
    </div>
  );
}

export function NotAvailable({ feature, reason }: { feature: string; reason: string }) {
  return (
    <Notice kind="unavailable">
      <strong>{feature}: noch nicht verfügbar.</strong> {reason}
    </Notice>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-500">
      <Loader2 className="animate-spin" size={16} />
      {label}
    </span>
  );
}

// ---------- Hooks ----------

// eslint-disable-next-line react-refresh/only-export-components
export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Eingaben mit Verzögerung speichern (Autospeichern). */
// eslint-disable-next-line react-refresh/only-export-components
export function useAutosave<T>(value: T, save: (v: T) => void | Promise<void>, ms = 600) {
  const first = useRef(true);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => void saveRef.current(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
}

export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setDraft("");
  };
  return (
    <div className="input flex flex-wrap items-center gap-1.5 py-1.5">
      {value.map((t) => (
        <span key={t} className="chip">
          {t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`${t} entfernen`}>
            <X size={12} />
          </button>
        </span>
      ))}
      <input
        className="min-w-24 flex-1 bg-transparent py-0.5 outline-none"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
      />
    </div>
  );
}
