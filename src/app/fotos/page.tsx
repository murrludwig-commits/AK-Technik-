import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Fotos des AK Technik" };
type Search = Promise<{ vor?: string }>;
interface PublicPhoto { id: string; path: string; thumb_path: string; caption: string; width: number | null; height: number | null; published_at: string; event_title: string | null }

export default function PublicPhotosPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PublicPhotos searchParams={searchParams} />
    </Suspense>
  );
}

/** Öffentliche Galerie (ohne Anmeldung): nur Fotos, die ein Admin mit Einwilligung freigegeben hat. */
async function PublicPhotos({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const before = sp.vor && !Number.isNaN(Date.parse(sp.vor)) ? sp.vor : null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("public_gallery", { p_limit: 36, p_before: before });
  const photos = (data ?? []) as PublicPhoto[];
  const storage = supabase.storage.from("gallery");
  const [{ data: thumbs }, { data: fulls }] = photos.length
    ? await Promise.all([storage.createSignedUrls(photos.map((p) => p.thumb_path), 3600), storage.createSignedUrls(photos.map((p) => p.path), 3600)])
    : [{ data: [] }, { data: [] }];
  const url = (list: { path: string | null; signedUrl: string | null }[] | null, path: string) => list?.find((s) => s.path === path)?.signedUrl ?? "";

  return (
    <div className="public-cal">
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>AK Technik</p>
          <h1 className="page-title">Fotos</h1>
        </div>
        <Link className="btn" href="/termine">Termine</Link>
      </header>
      {photos.length === 0 && <p className="muted">Noch keine Fotos veröffentlicht.</p>}
      <ul className="gallery-grid">
        {photos.map((p) => (
          <li key={p.id} className="gallery-card">
            <a href={url(fulls, p.path)} target="_blank" rel="noreferrer" className="gallery-card__img">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url(thumbs, p.thumb_path)} alt={p.caption || "Foto"} loading="lazy" />
            </a>
            {(p.caption || p.event_title) && (
              <div className="gallery-card__meta">
                {p.caption && <strong>{p.caption}</strong>}
                {p.event_title && <span className="muted" style={{ fontSize: 12 }}>{p.event_title}</span>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {photos.length === 36 && <p><Link className="btn" href={`/fotos?vor=${encodeURIComponent(photos[photos.length - 1].published_at)}`}>Ältere Fotos</Link></p>}
    </div>
  );
}
