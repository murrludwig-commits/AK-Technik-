import Link from "next/link";
import { can, type CurrentUser } from "@/lib/auth";
import { requireSupabaseConfig } from "@/lib/env";
import { fileIcon, formatSize } from "@/lib/files";
import { createClient } from "@/lib/supabase/server";
import { FileUpload } from "./FileUpload";

type Kind = "order" | "task" | "item" | "event";
const COL: Record<Kind, string> = { order: "order_id", task: "task_id", item: "item_id", event: "event_id" };

/** Dateien und Fotos zu einem Auftrag, einer Aufgabe, einem Gerät oder Termin (Konzept §17.2). */
export async function FileAttachments({ kind, id, user, title = "Dateien und Fotos" }: { kind: Kind; id: string; user: CurrentUser; title?: string }) {
  if (!can(user, "files.use") && !can(user, "files.manage")) return null;
  const supabase = await createClient();
  const [{ data: files }, { data: canAttach }] = await Promise.all([
    supabase.from("files").select("id, name, mime, size_bytes, updated_at").eq(COL[kind], id).is("deleted_at", null).order("updated_at", { ascending: false }),
    supabase.rpc("can_attach", { p_order: kind === "order" ? id : null, p_task: kind === "task" ? id : null, p_item: kind === "item" ? id : null, p_event: kind === "event" ? id : null }),
  ]);
  const { url, publishableKey } = requireSupabaseConfig();
  const target = { orderId: kind === "order" ? id : null, taskId: kind === "task" ? id : null, itemId: kind === "item" ? id : null, eventId: kind === "event" ? id : null };
  return (
    <section className="card no-print" aria-labelledby={`h-files-${id}`}>
      <h2 id={`h-files-${id}`} className="card__title">{title}</h2>
      {(files ?? []).length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch keine Dateien angehängt.</p> : (
        <ul className="filegrid">
          {(files ?? []).map((f) => (
            <li key={f.id} className="filerow">
              <span className="filerow__icon" aria-hidden="true">{fileIcon(f.mime, f.name)}</span>
              <Link className="filerow__name" href={`/dateien/datei/${f.id}`}>{f.name}</Link>
              <span className="filerow__side">{formatSize(f.size_bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      {canAttach ? <FileUpload target={target} label="Datei oder Foto anhängen" supabaseUrl={url} supabaseKey={publishableKey} /> : null}
    </section>
  );
}
