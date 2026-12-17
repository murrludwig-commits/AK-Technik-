import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { PrintButton } from "@/components/PrintButton";
import { can, requireUser } from "@/lib/auth";
import { LABEL_FORMATS, isLabelFormat, type LabelFormat } from "@/lib/labels";
import { tagPath } from "@/lib/inventory";
import { requestOrigin } from "@/lib/origin";
import { qrSvg } from "@/lib/qr";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Etiketten" };

type Search = Promise<{ ids?: string; alle?: string; format?: string; start?: string }>;

export default function LabelsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Labels searchParams={searchParams} />
    </Suspense>
  );
}

/** Druckbogen mit QR-Etiketten (z. B. zum Aufkleben auf Geräte und Kisten). */
async function Labels({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess permission="inventory.view" />;
  const { ids = "", alle = "", format: rawFormat = "", start: rawStart = "" } = await searchParams;
  const format: LabelFormat = isLabelFormat(rawFormat) ? rawFormat : "dezent";
  const spec = LABEL_FORMATS[format];
  const list = ids.split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
  // Erstes freies Feld auf einem schon angebrochenen Bogen (1 = oben links)
  const start = spec.perSheet ? Math.min(Math.max(Number.parseInt(rawStart, 10) || 1, 1), spec.perSheet) : 1;

  const supabase = await createClient();
  let query = supabase.from("items").select("id, name, inventory_number, tag_code").is("archived_at", null).order("name").limit(200);
  if (alle !== "1") query = query.in("id", list.length ? list : ["00000000-0000-0000-0000-000000000000"]);
  const { data: items } = await query;
  const origin = await requestOrigin();
  const labels = await Promise.all((items ?? []).map(async (i) => ({ ...i, svg: await qrSvg(`${origin}${tagPath(i.tag_code)}`, 120, format === "standard" ? 3 : 1) })));

  // In Bögen aufteilen (leere Felder am Anfang für angebrochene Bögen)
  const cells: ((typeof labels)[number] | null)[] = [...Array.from({ length: start - 1 }, () => null), ...labels];
  const per = spec.perSheet ?? Math.max(cells.length, 1);
  const sheets = labels.length ? Array.from({ length: Math.ceil(cells.length / per) }, (_, i) => cells.slice(i * per, (i + 1) * per)) : [];

  const keep = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ...(alle === "1" ? { alle: "1" } : { ids: list.join(",") }), format, ...extra });
    return `/inventar/etiketten?${q.toString()}`;
  };

  return (
    <>
      <header className="page-header no-print">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/inventar">Inventar</Link></p>
          <h1 className="page-title">Etiketten ({labels.length})</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {alle !== "1" && <Link className="btn" href={`/inventar/etiketten?alle=1&format=${format}`}>Alle Geräte</Link>}
          <PrintButton label="Etiketten drucken" />
        </div>
      </header>

      <section className="card no-print" aria-labelledby="h-format" style={{ marginBottom: 16 }}>
        <h2 id="h-format" className="card__title">Format</h2>
        <div className="segmented" role="radiogroup" aria-label="Etikettenformat">
          {(Object.keys(LABEL_FORMATS) as LabelFormat[]).map((f) => (
            <Link key={f} role="radio" aria-checked={f === format} className={`segmented__opt${f === format ? " is-active" : ""}`} href={keep({ format: f })}>
              {LABEL_FORMATS[f].name}
            </Link>
          ))}
        </div>
        <p className="muted" style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.5 }}>{spec.hint}</p>
        {spec.perSheet && (
          <form className="toolbar" action="/inventar/etiketten" style={{ marginTop: 10 }}>
            {alle === "1" ? <input type="hidden" name="alle" value="1" /> : <input type="hidden" name="ids" value={list.join(",")} />}
            <input type="hidden" name="format" value={format} />
            <div className="field" style={{ flex: "0 1 220px" }}>
              <label htmlFor="start">Bogen schon benutzt? Start bei Feld</label>
              <input id="start" name="start" type="number" min={1} max={spec.perSheet} defaultValue={start} />
            </div>
            <button type="submit" className="btn">Übernehmen</button>
          </form>
        )}
        <p className="muted" style={{ margin: "10px 0 0", fontSize: 12 }}>
          Beim Drucken „Tatsächliche Größe“ bzw. „100 %“ wählen und Kopf-/Fußzeilen ausschalten, sonst passen die Etiketten nicht auf den Bogen.
        </p>
      </section>

      {labels.length === 0 && <p className="muted">Keine Geräte ausgewählt.</p>}
      {sheets.map((sheet, si) => (
        <div key={si} className={`labels labels--${format}`}>
          {sheet.map((l, i) =>
            l === null ? (
              <div key={`leer-${si}-${i}`} className="label label--empty" aria-hidden="true" />
            ) : (
              <div key={l.id} className="label">
                <div className="label__qr" role="img" aria-label={`QR-Code ${l.inventory_number}`} dangerouslySetInnerHTML={{ __html: l.svg }} />
                {format !== "nurqr" && (
                  <div className="label__text">
                    {format === "standard" && <strong>{l.name}</strong>}
                    <span className="label__nr">{l.inventory_number}</span>
                    {format === "standard" && <span>AK Technik</span>}
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      ))}
    </>
  );
}
