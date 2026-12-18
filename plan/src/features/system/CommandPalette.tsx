// Globale Suche über alle Bereiche (lokal, funktioniert offline).
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Box, CalendarDays, FileText, PenTool, Search } from "lucide-react";
import { db } from "../../lib/db";
import { formatDate } from "../../lib/dates";

interface Hit {
  type: "event" | "poster" | "floorplan" | "file";
  id: string;
  title: string;
  sub: string;
  score: number;
}

function score(hay: string, q: string): number {
  const h = hay.toLowerCase();
  if (!h.includes(q)) return 0;
  return h.startsWith(q) ? 3 : 1;
}

export function useGlobalSearch(query: string, limit = 40): Hit[] {
  const events = useLiveQuery(() => db.events.toArray(), [], []);
  const posters = useLiveQuery(() => db.posters.toArray(), [], []);
  const plans = useLiveQuery(() => db.floorplans.toArray(), [], []);
  const files = useLiveQuery(() => db.files.toArray(), [], []);
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: Hit[] = [];
    for (const e of events) {
      if (e.deletedAt) continue;
      const s =
        score(e.name, q) * 3 +
        score(e.location, q) +
        score(e.description, q) +
        score(e.responsible.join(" "), q) +
        score(e.equipment.join(" "), q) +
        score(Object.values(e.customFields).join(" "), q);
      if (s) hits.push({ type: "event", id: e.id, title: e.name, sub: `${formatDate(e.date)} · ${e.location || "ohne Ort"}${e.archived ? " · Archiv" : ""}`, score: s });
    }
    for (const p of posters) {
      if (p.deletedAt) continue;
      const s = score(p.name, q) * 3 + score(p.elements.map((x) => x.text ?? "").join(" "), q);
      if (s) hits.push({ type: "poster", id: p.id, title: p.name, sub: "Plakat", score: s });
    }
    for (const p of plans) {
      if (p.deletedAt) continue;
      const s = score(p.name, q) * 3 + score(p.objects.map((o) => o.name).join(" "), q) + score(p.rooms.map((r) => r.name).join(" "), q);
      if (s) hits.push({ type: "floorplan", id: p.id, title: p.name, sub: `Grundriss · ${p.objects.length} Objekte`, score: s });
    }
    for (const f of files) {
      if (f.deletedAt) continue;
      const s = score(f.name, q) * 3 + score(f.tags.join(" "), q) * 2 + score(f.text ?? "", q) + score(f.summary ?? "", q);
      if (s) hits.push({ type: "file", id: f.id, title: f.name, sub: `Datei${f.tags.length ? " · " + f.tags.join(", ") : ""}`, score: s });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }, [query, events, posters, plans, files, limit]);
}

export function hitLink(h: Pick<Hit, "type" | "id">): string {
  return { event: `/veranstaltungen/${h.id}`, poster: `/plakate/${h.id}`, floorplan: `/grundrisse/${h.id}`, file: `/dateien?datei=${h.id}` }[h.type];
}

export const TYPE_ICON = {
  event: <CalendarDays size={16} />,
  poster: <PenTool size={16} />,
  floorplan: <Box size={16} />,
  file: <FileText size={16} />,
};

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const navigate = useNavigate();
  const hits = useGlobalSearch(q);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  if (!open) return null;
  const go = (h: Hit) => {
    navigate(hitLink(h));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-navy-950/50 p-4 pt-[10vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="card w-full max-w-xl animate-pop overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-white/10">
          <Search size={18} className="text-slate-400" />
          <input
            autoFocus
            className="w-full bg-transparent py-4 outline-none"
            placeholder="Alles durchsuchen – auch Dateiinhalte"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") setSel((s) => Math.min(s + 1, hits.length - 1));
              if (e.key === "ArrowUp") setSel((s) => Math.max(s - 1, 0));
              if (e.key === "Enter" && hits[sel]) go(hits[sel]);
            }}
          />
        </div>
        <div className="scroll-thin max-h-[55vh] overflow-y-auto p-2">
          {!q && <p className="p-4 text-sm text-slate-500">Suchbegriff eingeben. Durchsucht Namen, Orte, Personen, Technik, Plakattexte, Grundriss-Objekte und Dateiinhalte.</p>}
          {q && hits.length === 0 && <p className="p-4 text-sm text-slate-500">Keine Treffer für „{q}“.</p>}
          {hits.map((h, i) => (
            <button
              key={h.type + h.id}
              onClick={() => go(h)}
              onMouseEnter={() => setSel(i)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${i === sel ? "bg-brand-50 dark:bg-white/10" : ""}`}
            >
              <span className="text-brand-600 dark:text-brand-300">{TYPE_ICON[h.type]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{h.title}</span>
                <span className="block truncate text-xs text-slate-500">{h.sub}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
