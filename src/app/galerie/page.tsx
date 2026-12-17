import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { requireUser } from "@/lib/auth";
import { requireSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { deletePhoto, publishPhoto } from "./actions";
import { PhotoUpload } from "./PhotoUpload";

export const metadata: Metadata = { title: "Galerie" };
type Search = Promise<{ filter?: string; vor?: string; auftrag?: string }>;
const dFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const PAGE = 48;

/** Zeitpunkt vor n Tagen (für die Auswahl kürzlicher Aufträge). */
function daysAgoIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

interface Photo { id: string; path: string; thumb_path: string; caption: string; status: string; uploaded_by: string | null; created_at: string; order_id: string | null; order: { title: string; order_number: string } | null }

export default function GalleryPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Gallery searchParams={searchParams} />
    </Suspense>
  );
}

/** Interne Fotogalerie: alle Mitglieder sehen und laden hoch, Admins geben öffentlich frei. */
async function Gallery({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filter = ["oeffentlich", "meine"].includes(sp.filter ?? "") ? sp.filter! : "alle";
  const isAdmin = user.isOwner || user.role?.key === "admin";
  const supabase = await createClient();

  let q = supabase.from("gallery_photos")
    .select("id, path, thumb_path, caption, status, uploaded_by, created_at, order_id, order:orders(title, order_number)")
    .neq("status", "ausstehend").order("created_at", { ascending: false }).limit(PAGE);
  if (filter === "oeffentlich") q = q.eq("status", "oeffentlich");
  if (filter === "meine") q = q.eq("uploaded_by", user.id);
  if (sp.auftrag && /^[0-9a-f-]{36}$/.test(sp.auftrag)) q = q.eq("order_id", sp.auftrag);
  if (sp.vor && !Number.isNaN(Date.parse(sp.vor))) q = q.lt("created_at", sp.vor);
  const [{ data }, { data: members }, { data: orderRows }] = await Promise.all([
    q,
    supabase.rpc("active_members"),
    supabase.from("orders").select("id, title, order_number, starts_at").gte("starts_at", daysAgoIso(120))
      .order("starts_at", { ascending: false }).limit(60),
  ]);
  const photos = (data ?? []) as unknown as Photo[];
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const storage = supabase.storage.from("gallery");
  const [{ data: thumbs }, { data: fulls }] = photos.length
    ? await Promise.all([storage.createSignedUrls(photos.map((p) => p.thumb_path), 3600), storage.createSignedUrls(photos.map((p) => p.path), 3600)])
    : [{ data: [] }, { data: [] }];
  const url = (list: { path: string | null; signedUrl: string | null }[] | null, path: string) => list?.find((s) => s.path === path)?.signedUrl ?? "";
  const { url: sbUrl, publishableKey } = requireSupabaseConfig();
  const orders = (orderRows ?? []).map((o) => ({ id: o.id, label: `${o.title} (${o.order_number})` }));
  const link = (extra: Record<string, string>) => `/galerie?${new URLSearchParams({ filter, ...(sp.auftrag ? { auftrag: sp.auftrag } : {}), ...extra }).toString()}`;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>Fotos</p>
          <h1 className="page-title">Galerie</h1>
        </div>
        <Link className="btn" href="/fotos">Öffentliche Galerie ansehen</Link>
      </header>

      <PhotoUpload supabaseUrl={sbUrl} supabaseKey={publishableKey} orders={orders} />

      <div className="segmented" role="radiogroup" aria-label="Filter" style={{ margin: "16px 0" }}>
        {([["alle", "Alle"], ["oeffentlich", "Öffentlich"], ["meine", "Meine"]] as const).map(([k, l]) => (
          <Link key={k} role="radio" aria-checked={k === filter} className={`segmented__opt${k === filter ? " is-active" : ""}`} href={`/galerie?filter=${k}`}>{l}</Link>
        ))}
      </div>
      {sp.auftrag && <p className="muted">Nur Fotos eines Auftrags · <Link href={`/galerie?filter=${filter}`}>alle zeigen</Link></p>}

      {photos.length === 0 && <p className="muted">Noch keine Fotos{filter === "oeffentlich" ? " freigegeben" : ""}.</p>}
      <ul className="gallery-grid">
        {photos.map((p) => {
          const own = p.uploaded_by === user.id;
          return (
            <li key={p.id} className="gallery-card">
              <a href={url(fulls, p.path)} target="_blank" rel="noreferrer" className="gallery-card__img">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url(thumbs, p.thumb_path)} alt={p.caption || "Foto"} loading="lazy" />
                {p.status === "oeffentlich" && <span className="chip chip--ok gallery-card__badge">öffentlich</span>}
              </a>
              <div className="gallery-card__meta">
                {p.caption && <strong>{p.caption}</strong>}
                <span className="muted" style={{ fontSize: 12 }}>
                  {own ? "von dir" : names.get(p.uploaded_by ?? "") ? `von ${names.get(p.uploaded_by ?? "")}` : ""} · {dFmt.format(new Date(p.created_at))}
                </span>
                {p.order && p.order_id && <Link href={link({ auftrag: p.order_id })} style={{ fontSize: 12 }}>{p.order.title}</Link>}
              </div>
              {(isAdmin || own) && (
                <div className="gallery-card__actions">
                  {isAdmin && p.status === "intern" && (
                    <ActionForm action={publishPhoto} submitLabel="Öffentlich freigeben" pendingLabel="…" variant="secondary" className="form">
                      <input type="hidden" name="photo_id" value={p.id} />
                      <input type="hidden" name="public" value="1" />
                      <label className="check" style={{ fontSize: 12 }}>
                        <input type="checkbox" name="consent" required />
                        Alle abgebildeten Personen (bei Minderjährigen die Eltern) haben eingewilligt.
                      </label>
                    </ActionForm>
                  )}
                  {isAdmin && p.status === "oeffentlich" && (
                    <ActionForm action={publishPhoto} submitLabel="Nicht mehr öffentlich" pendingLabel="…" variant="secondary" className="form">
                      <input type="hidden" name="photo_id" value={p.id} />
                      <input type="hidden" name="public" value="0" />
                    </ActionForm>
                  )}
                  <ActionForm action={deletePhoto} submitLabel="Löschen" pendingLabel="…" variant="danger" className="form">
                    <input type="hidden" name="photo_id" value={p.id} />
                  </ActionForm>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {photos.length === PAGE && (
        <p><Link className="btn" href={link({ vor: photos[photos.length - 1].created_at })}>Ältere Fotos</Link></p>
      )}
    </>
  );
}
