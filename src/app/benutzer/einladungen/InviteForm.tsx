"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { readableMask } from "@/lib/qr-mask";
import { ActionForm } from "@/components/form/ActionForm";
import { Field, SelectField } from "@/components/form/Field";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export function InviteForm({ action, roles }: { action: Action; roles: { id: string; name: string }[] }) {
  return (
    <ActionForm action={action} submitLabel="Einladung erstellen" pendingLabel="Wird erstellt …" renderResult={(r) => r.data?.link && <InviteLink link={r.data.link} />}>
      <div className="form__row">
        <SelectField label="Rolle" name="role_id" required defaultValue={roles.find((r) => r.name === "Mitglied")?.id ?? ""}>
          <option value="" disabled>Bitte wählen</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </SelectField>
        <SelectField label="Gültig für" name="valid_days" defaultValue="7">
          <option value="1">1 Tag</option>
          <option value="7">7 Tage</option>
          <option value="14">14 Tage</option>
          <option value="30">30 Tage</option>
        </SelectField>
      </div>
      <div className="form__row">
        <Field label="E-Mail (optional, nur als Notiz)" name="email" type="email" />
        <Field label="Notiz (optional)" name="note" maxLength={200} hint="Zum Beispiel der Name der eingeladenen Person" />
      </div>
    </ActionForm>
  );
}

function InviteLink({ link }: { link: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { margin: 4, width: 240, errorCorrectionLevel: "M", maskPattern: readableMask(link, "M"), color: { dark: "#0b1530", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="card card--accent" style={{ gap: 12 }}>
      <label className="field-label" htmlFor="invite-link">Einladungslink</label>
      <input id="invite-link" className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={copy}>{copied ? "Kopiert" : "Link kopieren"}</button>
      </div>
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element -- data-URL, keine Optimierung nötig
        <img src={qr} width={240} height={240} alt="QR-Code mit dem Einladungslink" style={{ borderRadius: 12, background: "#fff" }} />
      )}
    </div>
  );
}
