"use client";

import { useState } from "react";
import { exportFileName, toPlainText, toWordHtml, type ExportInput } from "@/lib/templates";

function download(name: string, type: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Export einer Vorlage: Drucken/PDF, Word (.doc), Text (.txt), Text kopieren. */
export function TemplateExport({ input, copyText }: { input: ExportInput; copyText?: string }) {
  const [copied, setCopied] = useState<"" | "ok" | "fehler">("");
  return (
    <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="btn" onClick={() => window.print()}>Drucken / PDF</button>
      <button type="button" className="btn" onClick={() => download(exportFileName(input.title, "doc"), "application/msword", "﻿" + toWordHtml(input))}>Word</button>
      <button type="button" className="btn" onClick={() => download(exportFileName(input.title, "txt"), "text/plain;charset=utf-8", "﻿" + toPlainText(input))}>Text</button>
      {copyText && (
        <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(copyText).then(() => setCopied("ok"), () => setCopied("fehler"))}>
          Text kopieren
        </button>
      )}
      {copied && <span role="status" className="muted" style={{ alignSelf: "center" }}>{copied === "ok" ? "Kopiert." : "Kopieren nicht möglich."}</span>}
    </div>
  );
}
