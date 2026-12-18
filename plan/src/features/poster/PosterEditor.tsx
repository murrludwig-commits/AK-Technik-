import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  Copy,
  Download,
  Eye,
  EyeOff,
  Grid3x3,
  Group,
  Image as ImageIcon,
  Info as InfoIcon,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Palette,
  Plus,
  QrCode,
  Redo2,
  Ruler,
  Shapes,
  Share2,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Table as TableIcon,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlock,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { db, uid } from "../../lib/db";
import { touchRecent } from "../../lib/settings";
import type { EventItem, Fill, Poster, PosterElement } from "../../lib/types";
import {
  FONT_FAMILIES,
  FORMATS,
  canvasToBlob,
  customFontsCss,
  exportPixelSize,
  isDigital,
  newElement,
  pdfFromCanvas,
  pxSize,
  registerCustomFonts,
  savePoster,
  svgToCanvas,
  templateFromEvent,
} from "../../lib/poster";
import { logHistory } from "../../lib/history";
import { downloadBlob, pickFiles, readFileAsDataURL, shareBlob } from "../../lib/download";
import { toast, toastError } from "../../lib/toast";
import { aiAnalyzeImage, aiDesignPoster, aiImprovePoster, aiSuggestColors, aiSuggestTexts } from "../../lib/ai/poster";
import { aiStatus } from "../../lib/ai/providers";
import { Field, Modal, Notice, Segmented, Spinner, cx, useConfirm, useOnline } from "../../components/ui";
import { ICONS, PosterSVG } from "./PosterRender";

const MAX_UNDO = 100;

export default function PosterEditorPage() {
  const { id = "" } = useParams();
  const poster = useLiveQuery(() => db.posters.get(id), [id]);
  useEffect(() => {
    if (id) void touchRecent("poster", id);
  }, [id]);
  if (poster === undefined) return <div className="p-8"><Spinner label="Plakat wird geladen…" /></div>;
  return <PosterEditor key={poster.id} initial={poster} />;
}

type DragState =
  | { mode: "move"; start: { x: number; y: number }; orig: Map<string, PosterElement> }
  | { mode: "resize"; handle: string; start: { x: number; y: number }; orig: PosterElement; keepRatio: boolean }
  | { mode: "rotate"; orig: PosterElement }
  | { mode: "guide"; index: number };

async function downscale(dataUrl: string, max = 2600): Promise<string> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  if (f >= 1 && dataUrl.length < 4_000_000) return dataUrl;
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * f);
  c.height = Math.round(img.naturalHeight * f);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL(dataUrl.startsWith("data:image/png") ? "image/png" : "image/jpeg", 0.9);
}

function PosterEditor({ initial }: { initial: Poster }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const confirm = useConfirm();
  const online = useOnline();
  const [doc, setDoc] = useState<Poster>(initial);
  const [past, setPast] = useState<Poster[]>([]);
  const [future, setFuture] = useState<Poster[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1); // Pixel pro mm (wird beim Start angepasst)
  const [showGrid, setShowGrid] = useState(false);
  const [snap, setSnap] = useState(true);
  const [gridSize, setGridSize] = useState(10);
  const [panel, setPanel] = useState<"props" | "layers" | "ai" | "doc">(params.get("ki") ? "ai" : "props");
  const [panelOpen, setPanelOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [fonts, setFonts] = useState<string[]>([]);
  const [aiText, setAiText] = useState("");
  const clipboard = useRef<PosterElement[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const savedOnce = useRef(false);
  const event = useLiveQuery(() => (doc.eventId ? db.events.get(doc.eventId) : undefined), [doc.eventId]);

  useEffect(() => {
    void registerCustomFonts().then(setFonts);
  }, []);

  // Passend einzoomen
  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const z = Math.min((el.clientWidth - 64) / doc.width, (el.clientHeight - 64) / doc.height);
    setZoom(Math.max(0.05, z));
  }, [doc.width, doc.height]);
  useEffect(() => {
    fit();
    const ro = new ResizeObserver(() => undefined);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatisch speichern
  useEffect(() => {
    if (doc === initial) return;
    const t = setTimeout(async () => {
      try {
        await savePoster(doc);
        if (!savedOnce.current) {
          savedOnce.current = true;
          await logHistory({ entity: "poster", entityId: doc.id, action: "update", label: `Plakat bearbeitet: ${doc.name}`, source: "user", before: initial, after: doc });
        }
      } catch (e) {
        toastError(e, "Speichern fehlgeschlagen");
      }
    }, 500);
    return () => clearTimeout(t);
  }, [doc, initial]);

  /** Änderung mit Rückgängig-Schritt */
  const commit = useCallback(
    (next: Poster | ((d: Poster) => Poster)) => {
      setDoc((cur) => {
        const n = typeof next === "function" ? next(cur) : next;
        if (n === cur) return cur;
        setPast((p) => [...p.slice(-MAX_UNDO + 1), cur]);
        setFuture([]);
        return n;
      });
    },
    [],
  );
  /** Änderung ohne eigenen Rückgängig-Schritt (während Ziehen) */
  const live = (fn: (d: Poster) => Poster) => setDoc(fn);

  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [doc, ...f]);
    setDoc(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, doc]);
    setDoc(future[0]);
    setFuture((f) => f.slice(1));
  };

  const selected = doc.elements.filter((e) => sel.includes(e.id));
  const single = selected.length === 1 ? selected[0] : null;

  const updateEls = (ids: string[], patch: Partial<PosterElement> | ((e: PosterElement) => Partial<PosterElement>)) =>
    commit((d) => ({ ...d, elements: d.elements.map((e) => (ids.includes(e.id) ? { ...e, ...(typeof patch === "function" ? patch(e) : patch) } : e)) }));

  const addEl = (el: PosterElement) => {
    commit((d) => ({ ...d, elements: [...d.elements, el] }));
    setSel([el.id]);
    setPanel("props");
    setPanelOpen(true);
  };

  const removeSel = () => {
    if (!sel.length) return;
    commit((d) => ({ ...d, elements: d.elements.filter((e) => !sel.includes(e.id)) }));
    setSel([]);
  };

  const duplicateSel = (from = selected) => {
    if (!from.length) return;
    const groupMap = new Map<string, string>();
    const copies = from.map((e) => {
      let g = e.groupId;
      if (g) {
        if (!groupMap.has(g)) groupMap.set(g, uid());
        g = groupMap.get(g);
      }
      return { ...e, id: uid(), x: e.x + 5, y: e.y + 5, groupId: g, locked: false };
    });
    commit((d) => ({ ...d, elements: [...d.elements, ...copies] }));
    setSel(copies.map((c) => c.id));
  };

  const groupSel = () => {
    if (sel.length < 2) return;
    const g = uid();
    updateEls(sel, { groupId: g });
    toast("Gruppiert", "success");
  };
  const ungroupSel = () => updateEls(sel, { groupId: undefined });

  const reorder = (id: string, dir: 1 | -1 | "top" | "bottom") =>
    commit((d) => {
      const list = [...d.elements];
      const i = list.findIndex((e) => e.id === id);
      if (i < 0) return d;
      const [el] = list.splice(i, 1);
      const j = dir === "top" ? list.length : dir === "bottom" ? 0 : Math.max(0, Math.min(list.length, i + dir));
      list.splice(j, 0, el);
      return { ...d, elements: list };
    });

  const align = (mode: "l" | "c" | "r" | "t" | "m" | "b") => {
    if (!selected.length) return;
    const box =
      selected.length === 1
        ? { x: 0, y: 0, w: doc.width, h: doc.height }
        : (() => {
            const x = Math.min(...selected.map((e) => e.x));
            const y = Math.min(...selected.map((e) => e.y));
            return { x, y, w: Math.max(...selected.map((e) => e.x + e.w)) - x, h: Math.max(...selected.map((e) => e.y + e.h)) - y };
          })();
    updateEls(sel, (e) => {
      if (mode === "l") return { x: box.x };
      if (mode === "c") return { x: box.x + box.w / 2 - e.w / 2 };
      if (mode === "r") return { x: box.x + box.w - e.w };
      if (mode === "t") return { y: box.y };
      if (mode === "m") return { y: box.y + box.h / 2 - e.h / 2 };
      return { y: box.y + box.h - e.h };
    });
  };

  // ---------- Zeiger (Maus, Stift, Finger) ----------

  const toMM = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const r = pt.matrixTransform(m.inverse());
    return { x: r.x, y: r.y };
  };

  const snapV = (v: number, axis: "x" | "y", size = 0) => {
    if (!snap) return v;
    const tol = 6 / zoom;
    const targets = [0, axis === "x" ? doc.width / 2 : doc.height / 2, axis === "x" ? doc.width : doc.height, ...doc.guides.filter((g) => g.axis === axis).map((g) => g.pos)];
    for (const t of targets) {
      if (Math.abs(v - t) < tol) return t;
      if (size && Math.abs(v + size / 2 - t) < tol) return t - size / 2;
      if (size && Math.abs(v + size - t) < tol) return t - size;
    }
    return showGrid ? Math.round(v / gridSize) * gridSize : v;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as Element;
    const handle = target.closest("[data-handle]")?.getAttribute("data-handle");
    const guide = target.closest("[data-guide]")?.getAttribute("data-guide");
    const elId = target.closest("[data-id]")?.getAttribute("data-id");
    const p = toMM(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (guide != null) {
      setPast((pp) => [...pp, doc]);
      drag.current = { mode: "guide", index: +guide };
      return;
    }
    if (handle && single) {
      setPast((pp) => [...pp, doc]);
      setFuture([]);
      if (handle === "rot") drag.current = { mode: "rotate", orig: single };
      else drag.current = { mode: "resize", handle, start: p, orig: single, keepRatio: e.shiftKey || single.type === "image" || single.type === "icon" || single.type === "qr" };
      return;
    }
    if (elId) {
      const el = doc.elements.find((x) => x.id === elId);
      if (!el) return;
      let ids = el.groupId ? doc.elements.filter((x) => x.groupId === el.groupId).map((x) => x.id) : [el.id];
      if (e.shiftKey) ids = sel.includes(el.id) ? sel.filter((s) => !ids.includes(s)) : [...sel, ...ids];
      else if (sel.includes(el.id)) ids = sel;
      setSel(ids);
      if (el.locked) return;
      const orig = new Map(doc.elements.filter((x) => ids.includes(x.id) && !x.locked).map((x) => [x.id, x]));
      setPast((pp) => [...pp, doc]);
      setFuture([]);
      drag.current = { mode: "move", start: p, orig };
      return;
    }
    setSel([]);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toMM(e);
    if (d.mode === "move") {
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      const first = [...d.orig.values()][0];
      let sdx = dx;
      let sdy = dy;
      if (first) {
        sdx = snapV(first.x + dx, "x", first.w) - first.x;
        sdy = snapV(first.y + dy, "y", first.h) - first.y;
      }
      live((doc) => ({ ...doc, elements: doc.elements.map((el) => (d.orig.has(el.id) ? { ...el, x: d.orig.get(el.id)!.x + sdx, y: d.orig.get(el.id)!.y + sdy } : el)) }));
    } else if (d.mode === "resize") {
      const o = d.orig;
      const a = (-o.rotation * Math.PI) / 180;
      const rx = p.x - d.start.x;
      const ry = p.y - d.start.y;
      const dx = rx * Math.cos(a) - ry * Math.sin(a);
      const dy = rx * Math.sin(a) + ry * Math.cos(a);
      let { x, y, w, h } = o;
      if (d.handle.includes("e")) w = o.w + dx;
      if (d.handle.includes("s")) h = o.h + dy;
      if (d.handle.includes("w")) {
        w = o.w - dx;
        x = o.x + dx;
      }
      if (d.handle.includes("n")) {
        h = o.h - dy;
        y = o.y + dy;
      }
      if (d.keepRatio) {
        const ratio = o.w / o.h;
        if (Math.abs(w / o.w) > Math.abs(h / o.h)) {
          const nh = w / ratio;
          if (d.handle.includes("n")) y = o.y + o.h - nh;
          h = nh;
        } else {
          const nw = h * ratio;
          if (d.handle.includes("w")) x = o.x + o.w - nw;
          w = nw;
        }
      }
      w = Math.max(2, w);
      h = Math.max(2, h);
      live((doc) => ({ ...doc, elements: doc.elements.map((el) => (el.id === o.id ? { ...el, x, y, w, h } : el)) }));
    } else if (d.mode === "rotate") {
      const o = d.orig;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      let ang = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      else for (const t of [0, 90, 180, 270, 360, -90]) if (Math.abs(ang - t) < 3) ang = t;
      ang = ((ang % 360) + 360) % 360;
      live((doc) => ({ ...doc, elements: doc.elements.map((el) => (el.id === o.id ? { ...el, rotation: Math.round(ang * 10) / 10 } : el)) }));
    } else if (d.mode === "guide") {
      live((doc) => ({ ...doc, guides: doc.guides.map((g, i) => (i === d.index ? { ...g, pos: Math.round((g.axis === "x" ? p.x : p.y) * 2) / 2 } : g)) }));
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === "guide") {
      // Hilfslinie außerhalb des Plakats gezogen → entfernen
      setDoc((cur) => ({ ...cur, guides: cur.guides.filter((g) => g.pos >= -2 && g.pos <= (g.axis === "x" ? cur.width : cur.height) + 2) }));
    }
  };

  // Tastatur
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "c") {
        clipboard.current = selected;
      } else if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        duplicateSel(clipboard.current);
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSel();
      } else if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroupSel();
        else groupSel();
      } else if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSel(doc.elements.map((x) => x.id));
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSel();
      } else if (e.key === "Escape") setSel([]);
      else if (e.key.startsWith("Arrow") && sel.length) {
        e.preventDefault();
        const s = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -s : e.key === "ArrowRight" ? s : 0;
        const dy = e.key === "ArrowUp" ? -s : e.key === "ArrowDown" ? s : 0;
        updateEls(sel, (el) => (el.locked ? {} : { x: el.x + dx, y: el.y + dy }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Zoom mit Strg+Mausrad / Trackpad-Pinch
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => Math.min(20, Math.max(0.05, z * (e.deltaY < 0 ? 1.1 : 0.9))));
  };
  // Pinch-Zoom auf dem iPad (zwei Finger)
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      pinch.current = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom };
      drag.current = null;
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinch.current) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom(Math.min(20, Math.max(0.05, pinch.current.z * (d / pinch.current.d))));
    }
  };

  // ---------- Hinzufügen ----------

  const addImage = async (logo = false) => {
    const [f] = await pickFiles("image/*");
    if (!f) return;
    const src = await downscale(await readFileAsDataURL(f));
    const img = new Image();
    img.src = src;
    await img.decode();
    const ratio = img.naturalWidth / img.naturalHeight;
    const w = Math.min(doc.width, doc.height) * (logo ? 0.25 : 0.6);
    addEl(newElement("image", doc, { name: logo ? "Logo" : f.name.replace(/\.[^.]+$/, ""), src, w, h: w / ratio, fit: logo ? "contain" : "cover" }));
  };

  const setBackgroundImage = async () => {
    const [f] = await pickFiles("image/*");
    if (!f) return;
    const src = await downscale(await readFileAsDataURL(f), 3500);
    commit((d) => ({ ...d, background: { ...d.background, image: src } }));
  };

  const uploadFont = async () => {
    const [f] = await pickFiles(".ttf,.otf,.woff,.woff2,font/*");
    if (!f) return;
    const family = f.name.replace(/\.[^.]+$/, "");
    await db.fonts.put({ id: uid(), family, data: f });
    setFonts(await registerCustomFonts());
    toast(`Schrift „${family}“ hinzugefügt`, "success");
  };

  // ---------- Export ----------

  const buildSvg = async (bleed: number) => {
    const css = await customFontsCss();
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(<PosterSVG poster={doc} bleed={bleed} fontsCss={css} exportMode />);
  };

  const previewPng = async (): Promise<string> => {
    const svg = await buildSvg(0);
    const f = 1000 / Math.max(doc.width, doc.height);
    const c = await svgToCanvas(svg, Math.round(doc.width * f), Math.round(doc.height * f), "#ffffff");
    return c.toDataURL("image/png");
  };

  // ---------- Darstellung ----------
  const W = doc.width * zoom;
  const H = doc.height * zoom;
  const hs = 10 / zoom; // Griffgröße in mm

  const selectionBox = useMemo(() => {
    if (!selected.length || selected.length === 1) return null;
    const x = Math.min(...selected.map((e) => e.x));
    const y = Math.min(...selected.map((e) => e.y));
    return { x, y, w: Math.max(...selected.map((e) => e.x + e.w)) - x, h: Math.max(...selected.map((e) => e.y + e.h)) - y };
  }, [selected]);

  return (
    <div className="flex h-full flex-col">
      {/* Werkzeugleiste oben */}
      <div className="no-print flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-2 py-1.5 dark:border-white/5 dark:bg-navy-900/60">
        <button className="icon-btn" onClick={() => navigate("/plakate")} aria-label="Zurück">
          <ArrowLeft size={19} />
        </button>
        <input className="w-40 rounded-lg bg-transparent px-2 py-1 font-semibold outline-none focus:bg-slate-100 md:w-64 dark:focus:bg-white/5" value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} aria-label="Name" />
        <div className="mx-1 h-6 w-px bg-slate-200 dark:bg-white/10" />
        <button className="icon-btn" onClick={undo} disabled={!past.length} title="Rückgängig (Strg+Z)">
          <Undo2 size={18} />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!future.length} title="Wiederholen (Strg+Y)">
          <Redo2 size={18} />
        </button>
        <div className="mx-1 h-6 w-px bg-slate-200 dark:bg-white/10" />
        <button className="icon-btn" onClick={() => setZoom((z) => Math.max(0.05, z / 1.25))} title="Verkleinern">
          <Minus size={18} />
        </button>
        <button className="min-w-14 rounded-lg px-1 text-xs font-medium tabular-nums hover:bg-slate-100 dark:hover:bg-white/5" onClick={fit} title="Einpassen">
          {Math.round((zoom / 3.78) * 100)} %
        </button>
        <button className="icon-btn" onClick={() => setZoom((z) => Math.min(20, z * 1.25))} title="Vergrößern">
          <Plus size={18} />
        </button>
        <button className="icon-btn" onClick={fit} title="Ganzes Plakat">
          <Maximize2 size={17} />
        </button>
        <button className={cx("icon-btn", showGrid && "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200")} onClick={() => setShowGrid(!showGrid)} title="Raster">
          <Grid3x3 size={18} />
        </button>
        <button className={cx("icon-btn", snap && "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200")} onClick={() => setSnap(!snap)} title="Einrasten (Raster, Mitte, Hilfslinien)">
          <Magnet size={18} />
        </button>
        <button className="icon-btn" title="Hilfslinien hinzufügen (senkrecht + waagerecht)" onClick={() => commit((d) => ({ ...d, guides: [...d.guides, { axis: "x", pos: d.width / 2 }, { axis: "y", pos: d.height / 2 }] }))}>
          <Ruler size={18} />
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn-secondary hidden sm:inline-flex" onClick={() => { setPanel("ai"); setPanelOpen(true); }}>
            <Sparkles size={16} /> KI
          </button>
          <button className="btn-primary" onClick={() => setExportOpen(true)}>
            <Download size={16} /> Export
          </button>
          <button className="icon-btn" onClick={() => setPanelOpen(!panelOpen)} title="Seitenleiste">
            <SlidersHorizontal size={18} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Werkzeuge links */}
        <div className="no-print scroll-thin flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-slate-200 bg-white py-2 dark:border-white/5 dark:bg-navy-900/60">
          <ToolBtn icon={<Type size={19} />} label="Text" onClick={() => addEl(newElement("text", doc))} />
          <ToolBtn icon={<ImageIcon size={19} />} label="Bild" onClick={() => addImage(false)} />
          <ToolBtn icon={<Upload size={19} />} label="Logo" onClick={() => addImage(true)} />
          <ShapeMenu onPick={(shape) => addEl(newElement("shape", doc, { shape, name: { rect: "Rechteck", ellipse: "Ellipse", triangle: "Dreieck", line: "Linie", star: "Stern", diamond: "Raute" }[shape], h: shape === "line" ? 2 : undefined }))} />
          <ToolBtn icon={<Smile size={19} />} label="Icon" onClick={() => addEl(newElement("icon", doc))} />
          <ToolBtn icon={<QrCode size={19} />} label="QR" onClick={() => addEl(newElement("qr", doc))} />
          <ToolBtn icon={<TableIcon size={19} />} label="Tabelle" onClick={() => addEl(newElement("table", doc))} />
          <ToolBtn icon={<InfoIcon size={19} />} label="Info" onClick={() => addEl(newElement("info", doc))} />
          <div className="my-1 h-px w-8 bg-slate-200 dark:bg-white/10" />
          <ToolBtn icon={<Palette size={19} />} label="Fläche" onClick={() => { setSel([]); setPanel("doc"); setPanelOpen(true); }} />
          <ToolBtn icon={<Layers size={19} />} label="Ebenen" onClick={() => { setPanel("layers"); setPanelOpen(true); }} />
        </div>

        {/* Zeichenfläche */}
        <div
          ref={wrapRef}
          className="checker relative min-w-0 flex-1 overflow-auto bg-slate-200/70 dark:bg-navy-950"
          onWheel={onWheel}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={() => (pinch.current = null)}
          onPointerDown={(e) => e.target === e.currentTarget && setSel([])}
        >
          <div className="flex min-h-full min-w-full items-center justify-center p-8" style={{ width: W + 64, height: H + 64 }}>
            <div className="shadow-2xl shadow-navy-950/30" style={{ width: W, height: H }}>
              <svg
                ref={svgRef}
                width={W}
                height={H}
                viewBox={`0 0 ${doc.width} ${doc.height}`}
                className="block touch-none select-none"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onDoubleClick={() => single && (setPanel("props"), setPanelOpen(true))}
              >
                <PosterSVG poster={doc} />
                {/* Überlagerung: Raster, Hilfslinien, Auswahl */}
                {showGrid && (
                  <g pointerEvents="none" opacity={0.35}>
                    {Array.from({ length: Math.floor(doc.width / gridSize) }, (_, i) => (
                      <line key={"gx" + i} x1={(i + 1) * gridSize} x2={(i + 1) * gridSize} y1={0} y2={doc.height} stroke="#7c3aed" strokeWidth={0.5 / zoom} />
                    ))}
                    {Array.from({ length: Math.floor(doc.height / gridSize) }, (_, i) => (
                      <line key={"gy" + i} y1={(i + 1) * gridSize} y2={(i + 1) * gridSize} x1={0} x2={doc.width} stroke="#7c3aed" strokeWidth={0.5 / zoom} />
                    ))}
                  </g>
                )}
                {doc.guides.map((g, i) =>
                  g.axis === "x" ? (
                    <g key={"g" + i} data-guide={i} style={{ cursor: "ew-resize" }}>
                      <line x1={g.pos} x2={g.pos} y1={0} y2={doc.height} stroke="transparent" strokeWidth={12 / zoom} />
                      <line x1={g.pos} x2={g.pos} y1={0} y2={doc.height} stroke="#06b6d4" strokeWidth={1 / zoom} strokeDasharray={`${4 / zoom} ${3 / zoom}`} />
                    </g>
                  ) : (
                    <g key={"g" + i} data-guide={i} style={{ cursor: "ns-resize" }}>
                      <line y1={g.pos} y2={g.pos} x1={0} x2={doc.width} stroke="transparent" strokeWidth={12 / zoom} />
                      <line y1={g.pos} y2={g.pos} x1={0} x2={doc.width} stroke="#06b6d4" strokeWidth={1 / zoom} strokeDasharray={`${4 / zoom} ${3 / zoom}`} />
                    </g>
                  ),
                )}
                {selected.map((el) => (
                  <g key={"s" + el.id} transform={`translate(${el.x} ${el.y}) rotate(${el.rotation} ${el.w / 2} ${el.h / 2})`}>
                    <rect width={el.w} height={el.h} fill="none" stroke={el.locked ? "#f59e0b" : "#7c3aed"} strokeWidth={1.5 / zoom} pointerEvents="none" />
                    {single && !el.locked && (
                      <>
                        {[
                          ["nw", 0, 0],
                          ["ne", el.w, 0],
                          ["sw", 0, el.h],
                          ["se", el.w, el.h],
                          ["n", el.w / 2, 0],
                          ["s", el.w / 2, el.h],
                          ["w", 0, el.h / 2],
                          ["e", el.w, el.h / 2],
                        ].map(([h, x, y]) => (
                          <rect key={h as string} data-handle={h} x={(x as number) - hs / 2} y={(y as number) - hs / 2} width={hs} height={hs} rx={hs / 4} fill="#fff" stroke="#7c3aed" strokeWidth={1.5 / zoom} style={{ cursor: `${h}-resize` }} />
                        ))}
                        <line x1={el.w / 2} x2={el.w / 2} y1={0} y2={-hs * 2.2} stroke="#7c3aed" strokeWidth={1.5 / zoom} pointerEvents="none" />
                        <circle data-handle="rot" cx={el.w / 2} cy={-hs * 2.6} r={hs * 0.7} fill="#7c3aed" stroke="#fff" strokeWidth={1.5 / zoom} style={{ cursor: "grab" }} />
                      </>
                    )}
                  </g>
                ))}
                {selectionBox && <rect x={selectionBox.x} y={selectionBox.y} width={selectionBox.w} height={selectionBox.h} fill="none" stroke="#7c3aed" strokeDasharray={`${4 / zoom} ${3 / zoom}`} strokeWidth={1 / zoom} pointerEvents="none" />}
              </svg>
            </div>
          </div>
          {selected.length > 0 && (
            <div className="no-print sticky bottom-3 left-0 z-10 mx-auto flex w-fit flex-wrap items-center gap-0.5 rounded-2xl border border-slate-200 bg-white/95 p-1 shadow-lg backdrop-blur dark:border-white/10 dark:bg-navy-900/95">
              <button className="icon-btn size-9" title="Duplizieren (Strg+D)" onClick={() => duplicateSel()}><Copy size={16} /></button>
              <button className="icon-btn size-9" title="Nach vorne" onClick={() => sel.forEach((id) => reorder(id, 1))}><ArrowUp size={16} /></button>
              <button className="icon-btn size-9" title="Nach hinten" onClick={() => sel.forEach((id) => reorder(id, -1))}><ArrowDown size={16} /></button>
              {sel.length > 1 && <button className="icon-btn size-9" title="Gruppieren (Strg+G)" onClick={groupSel}><Group size={16} /></button>}
              {selected.some((e) => e.groupId) && <button className="icon-btn size-9" title="Gruppierung aufheben" onClick={ungroupSel}><Ungroup size={16} /></button>}
              <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-white/10" />
              <button className="icon-btn size-9" title="Links ausrichten" onClick={() => align("l")}><AlignStartVertical size={16} /></button>
              <button className="icon-btn size-9" title="Horizontal zentrieren" onClick={() => align("c")}><AlignCenterVertical size={16} /></button>
              <button className="icon-btn size-9" title="Rechts ausrichten" onClick={() => align("r")}><AlignEndVertical size={16} /></button>
              <button className="icon-btn size-9" title="Oben ausrichten" onClick={() => align("t")}><AlignStartHorizontal size={16} /></button>
              <button className="icon-btn size-9" title="Vertikal zentrieren" onClick={() => align("m")}><AlignCenterHorizontal size={16} /></button>
              <button className="icon-btn size-9" title="Unten ausrichten" onClick={() => align("b")}><AlignEndHorizontal size={16} /></button>
              <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-white/10" />
              <button className="icon-btn size-9 text-red-600" title="Löschen (Entf)" onClick={removeSel}><Trash2 size={16} /></button>
            </div>
          )}
        </div>

        {/* Seitenleiste rechts */}
        {panelOpen && (
          <aside className="no-print absolute inset-y-0 right-0 z-20 flex w-[min(92vw,330px)] shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl md:relative md:shadow-none dark:border-white/5 dark:bg-navy-900">
            <div className="flex items-center gap-1 border-b border-slate-200 p-2 dark:border-white/5">
              <Segmented
                size="sm"
                value={panel}
                onChange={setPanel}
                options={[
                  { value: "props", label: "Element" },
                  { value: "layers", label: "Ebenen" },
                  { value: "ai", label: "KI" },
                  { value: "doc", label: "Plakat" },
                ]}
              />
              <button className="icon-btn ml-auto size-8 md:hidden" onClick={() => setPanelOpen(false)} aria-label="Schließen"><X size={16} /></button>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto p-4">
              {panel === "props" &&
                (single ? (
                  <ElementProps el={single} fonts={fonts} onUploadFont={uploadFont} onChange={(patch) => updateEls([single.id], patch)} onAnalyze={async () => {
                    if (!single.src) return;
                    try {
                      toast("Bild wird von der KI analysiert…");
                      const r = await aiAnalyzeImage(single.src, "");
                      setAiText(r);
                      setPanel("ai");
                    } catch (e) {
                      toastError(e, "KI-Bildanalyse");
                    }
                  }} />
                ) : selected.length > 1 ? (
                  <div className="space-y-3 text-sm">
                    <p>{selected.length} Elemente ausgewählt.</p>
                    <Field label="Deckkraft">
                      <input type="range" min={0} max={1} step={0.05} className="w-full accent-brand-600" value={selected[0].opacity} onChange={(e) => updateEls(sel, { opacity: +e.target.value })} />
                    </Field>
                    <button className="btn-secondary w-full" onClick={groupSel}><Group size={16} /> Gruppieren</button>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Element auf der Zeichenfläche antippen, um es zu bearbeiten. Mit Umschalt-Taste mehrere auswählen.</p>
                ))}
              {panel === "layers" && (
                <div className="space-y-1">
                  {[...doc.elements].reverse().map((el) => (
                    <div key={el.id} className={cx("flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm", sel.includes(el.id) ? "bg-brand-50 dark:bg-brand-500/15" : "hover:bg-slate-50 dark:hover:bg-white/5")}>
                      <button className="min-w-0 flex-1 truncate text-left" onClick={(e) => setSel(e.shiftKey ? [...sel, el.id] : [el.id])}>
                        {el.groupId && <span className="mr-1 text-brand-500">▣</span>}
                        {el.name}
                      </button>
                      <button className="icon-btn size-7" onClick={() => reorder(el.id, 1)} title="Nach oben"><ArrowUp size={14} /></button>
                      <button className="icon-btn size-7" onClick={() => reorder(el.id, -1)} title="Nach unten"><ArrowDown size={14} /></button>
                      <button className="icon-btn size-7" onClick={() => updateEls([el.id], { hidden: !el.hidden })} title="Sichtbar">{el.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                      <button className="icon-btn size-7" onClick={() => updateEls([el.id], { locked: !el.locked })} title="Sperren">{el.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
                    </div>
                  ))}
                  {doc.elements.length === 0 && <p className="text-sm text-slate-500">Noch keine Elemente.</p>}
                  {doc.guides.length > 0 && (
                    <div className="mt-4 border-t border-slate-200 pt-3 dark:border-white/10">
                      <div className="label">Hilfslinien</div>
                      {doc.guides.map((g, i) => (
                        <div key={i} className="flex items-center gap-2 text-sm">
                          <span className="flex-1">{g.axis === "x" ? "Senkrecht" : "Waagerecht"} bei</span>
                          <input type="number" className="input w-24 py-1" value={Math.round(g.pos * 10) / 10} onChange={(e) => commit((d) => ({ ...d, guides: d.guides.map((x, j) => (j === i ? { ...x, pos: +e.target.value } : x)) }))} />
                          <span>mm</span>
                          <button className="icon-btn size-7" onClick={() => commit((d) => ({ ...d, guides: d.guides.filter((_, j) => j !== i) }))}><X size={14} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {panel === "doc" && <DocProps doc={doc} commit={commit} onBgImage={setBackgroundImage} gridSize={gridSize} setGridSize={setGridSize} />}
              {panel === "ai" && (
                <AIPanel
                  doc={doc}
                  event={event}
                  online={online}
                  commit={commit}
                  previewPng={previewPng}
                  confirmReplace={() => (doc.elements.length ? confirm({ title: "Plakat ersetzen?", text: "Der KI-Entwurf ersetzt den aktuellen Inhalt. Du kannst es mit „Rückgängig“ jederzeit zurückholen.", confirmLabel: "Ersetzen" }) : Promise.resolve(true))}
                  aiText={aiText}
                  setAiText={setAiText}
                  setSel={setSel}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} doc={doc} buildSvg={buildSvg} />
    </div>
  );
}

function ToolBtn({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-12 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] text-slate-600 hover:bg-slate-100 active:scale-95 dark:text-slate-300 dark:hover:bg-white/5" title={label}>
      {icon}
      {label}
    </button>
  );
}

function ShapeMenu({ onPick }: { onPick: (s: NonNullable<PosterElement["shape"]>) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <ToolBtn icon={<Shapes size={19} />} label="Form" onClick={() => setOpen(!open)} />
      {open && (
        <div className="card absolute top-0 left-14 z-30 grid w-40 grid-cols-2 gap-1 p-2">
          {(["rect", "ellipse", "triangle", "diamond", "star", "line"] as const).map((s) => (
            <button key={s} className="btn-ghost min-h-8 px-2 text-xs" onClick={() => { onPick(s); setOpen(false); }}>
              {{ rect: "Rechteck", ellipse: "Ellipse", triangle: "Dreieck", diamond: "Raute", star: "Stern", line: "Linie" }[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FillEditor({ fill, onChange }: { fill: Fill; onChange: (f: Fill) => void }) {
  return (
    <div className="space-y-2">
      <select className="input" value={fill.type} onChange={(e) => onChange({ ...fill, type: e.target.value as Fill["type"], color2: fill.color2 ?? "#7c3aed" })}>
        <option value="solid">Farbe</option>
        <option value="linear">Linearer Verlauf</option>
        <option value="radial">Radialer Verlauf</option>
      </select>
      <div className="flex items-center gap-2">
        <input type="color" className="h-9 w-12 rounded-lg" value={fill.color.slice(0, 7)} onChange={(e) => onChange({ ...fill, color: e.target.value })} />
        <input className="input" value={fill.color} onChange={(e) => onChange({ ...fill, color: e.target.value })} />
      </div>
      {fill.type !== "solid" && (
        <>
          <div className="flex items-center gap-2">
            <input type="color" className="h-9 w-12 rounded-lg" value={(fill.color2 ?? "#000000").slice(0, 7)} onChange={(e) => onChange({ ...fill, color2: e.target.value })} />
            <input className="input" value={fill.color2 ?? ""} onChange={(e) => onChange({ ...fill, color2: e.target.value })} />
          </div>
          {fill.type === "linear" && (
            <Field label={`Winkel ${fill.angle ?? 90}°`}>
              <input type="range" min={0} max={360} className="w-full accent-brand-600" value={fill.angle ?? 90} onChange={(e) => onChange({ ...fill, angle: +e.target.value })} />
            </Field>
          )}
        </>
      )}
    </div>
  );
}

function NumField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <Field label={label}>
      <input type="number" step={step} className="input px-2" value={Math.round(value * 10) / 10} onChange={(e) => onChange(+e.target.value)} />
    </Field>
  );
}

function ElementProps({ el, onChange, fonts, onUploadFont, onAnalyze }: { el: PosterElement; onChange: (p: Partial<PosterElement>) => void; fonts: string[]; onUploadFont: () => void; onAnalyze: () => void }) {
  const families = [...FONT_FAMILIES, ...fonts.map((f) => `"${f}"`)];
  return (
    <div className="space-y-4">
      <Field label="Name">
        <input className="input" value={el.name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="X (mm)" value={el.x} onChange={(x) => onChange({ x })} />
        <NumField label="Y (mm)" value={el.y} onChange={(y) => onChange({ y })} />
        <NumField label="Breite (mm)" value={el.w} onChange={(w) => onChange({ w: Math.max(1, w) })} />
        <NumField label="Höhe (mm)" value={el.h} onChange={(h) => onChange({ h: Math.max(1, h) })} />
        <NumField label="Drehung (°)" value={el.rotation} onChange={(rotation) => onChange({ rotation })} />
        <Field label="Deckkraft">
          <input type="range" min={0} max={1} step={0.05} className="mt-3 w-full accent-brand-600" value={el.opacity} onChange={(e) => onChange({ opacity: +e.target.value })} />
        </Field>
      </div>

      {(el.type === "text" || el.type === "info") && (
        <>
          {el.type === "info" && (
            <Field label="Beschriftung">
              <input className="input" value={el.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} />
            </Field>
          )}
          <Field label="Text">
            <textarea className="input min-h-24" value={el.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          </Field>
          <Field label="Schriftart">
            <select className="input" value={el.fontFamily} onChange={(e) => onChange({ fontFamily: e.target.value })}>
              {families.map((f) => (
                <option key={f} value={f}>
                  {f.split(",")[0].replace(/['"]/g, "")}
                </option>
              ))}
            </select>
          </Field>
          <button className="btn-ghost w-full text-xs" onClick={onUploadFont}>
            <Upload size={14} /> Eigene Schrift hochladen (TTF/OTF/WOFF)
          </button>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Größe (pt)" value={el.fontSize ?? 24} onChange={(fontSize) => onChange({ fontSize: Math.max(2, fontSize) })} />
            {el.type === "text" && (
              <Field label="Stärke">
                <select className="input px-2" value={el.fontWeight} onChange={(e) => onChange({ fontWeight: +e.target.value })}>
                  {[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </Field>
            )}
          </div>
          {el.type === "text" && (
            <div className="flex flex-wrap items-center gap-2">
              <Segmented size="sm" value={el.align ?? "left"} onChange={(align) => onChange({ align })} options={[{ value: "left", label: "Links" }, { value: "center", label: "Mitte" }, { value: "right", label: "Rechts" }]} />
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="accent-brand-600" checked={!!el.italic} onChange={(e) => onChange({ italic: e.target.checked })} /> Kursiv</label>
            </div>
          )}
          {el.type === "text" && (
            <Field label={`Zeilenabstand ${el.lineHeight ?? 1.15}`}>
              <input type="range" min={0.8} max={2.5} step={0.05} className="w-full accent-brand-600" value={el.lineHeight ?? 1.15} onChange={(e) => onChange({ lineHeight: +e.target.value })} />
            </Field>
          )}
          <Field label="Textfarbe">
            <input type="color" className="h-9 w-full rounded-lg" value={(el.color ?? "#000000").slice(0, 7)} onChange={(e) => onChange({ color: e.target.value })} />
          </Field>
          {el.type === "info" && (
            <>
              <Field label="Icon"><IconPicker value={el.icon} onChange={(icon) => onChange({ icon })} allowNone /></Field>
              <Field label="Hintergrund"><FillEditor fill={el.fill ?? { type: "solid", color: "#eef2ff" }} onChange={(fill) => onChange({ fill })} /></Field>
              <NumField label="Eckenradius (mm)" value={el.radius ?? 0} onChange={(radius) => onChange({ radius })} />
            </>
          )}
        </>
      )}

      {el.type === "shape" && (
        <>
          <Field label="Form">
            <select className="input" value={el.shape} onChange={(e) => onChange({ shape: e.target.value as PosterElement["shape"] })}>
              <option value="rect">Rechteck</option>
              <option value="ellipse">Ellipse</option>
              <option value="triangle">Dreieck</option>
              <option value="diamond">Raute</option>
              <option value="star">Stern</option>
              <option value="line">Linie</option>
            </select>
          </Field>
          <Field label="Füllung"><FillEditor fill={el.fill ?? { type: "solid", color: "#7c3aed" }} onChange={(fill) => onChange({ fill })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Rahmen (mm)" step={0.5} value={el.strokeWidth ?? 0} onChange={(strokeWidth) => onChange({ strokeWidth: Math.max(0, strokeWidth) })} />
            <Field label="Rahmenfarbe"><input type="color" className="h-9 w-full rounded-lg" value={(el.stroke ?? "#000000").slice(0, 7)} onChange={(e) => onChange({ stroke: e.target.value })} /></Field>
          </div>
          {el.shape === "rect" && <NumField label="Eckenradius (mm)" value={el.radius ?? 0} onChange={(radius) => onChange({ radius })} />}
        </>
      )}

      {el.type === "image" && (
        <>
          <Field label="Einpassen">
            <Segmented size="sm" value={el.fit ?? "cover"} onChange={(fit) => onChange({ fit })} options={[{ value: "cover", label: "Füllen" }, { value: "contain", label: "Ganz zeigen" }]} />
          </Field>
          <button className="btn-secondary w-full" onClick={async () => { const [f] = await pickFiles("image/*"); if (f) onChange({ src: await downscale(await readFileAsDataURL(f)) }); }}>
            <ImageIcon size={16} /> Bild ersetzen
          </button>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Eckenradius" value={el.radius ?? 0} onChange={(radius) => onChange({ radius })} />
            <NumField label="Rahmen (mm)" step={0.5} value={el.strokeWidth ?? 0} onChange={(strokeWidth) => onChange({ strokeWidth, stroke: el.stroke ?? "#ffffff" })} />
          </div>
          <button className="btn-secondary w-full" onClick={onAnalyze}>
            <Bot size={16} /> Bild mit KI analysieren
          </button>
        </>
      )}

      {el.type === "icon" && (
        <>
          <Field label="Icon"><IconPicker value={el.icon} onChange={(icon) => onChange({ icon })} /></Field>
          <Field label="Farbe"><input type="color" className="h-9 w-full rounded-lg" value={(el.color ?? "#000000").slice(0, 7)} onChange={(e) => onChange({ color: e.target.value })} /></Field>
          <NumField label="Linienstärke" step={0.25} value={el.strokeWidth ?? 2} onChange={(strokeWidth) => onChange({ strokeWidth })} />
        </>
      )}

      {el.type === "qr" && (
        <>
          <Field label="Inhalt (Link oder Text)"><input className="input" value={el.qrValue ?? ""} onChange={(e) => onChange({ qrValue: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Farbe"><input type="color" className="h-9 w-full rounded-lg" value={(el.color ?? "#000000").slice(0, 7)} onChange={(e) => onChange({ color: e.target.value })} /></Field>
            <Field label="Hintergrund"><input type="color" className="h-9 w-full rounded-lg" value={(el.fill?.color ?? "#ffffff").slice(0, 7)} onChange={(e) => onChange({ fill: { type: "solid", color: e.target.value } })} /></Field>
          </div>
          <Notice kind="info">Nach dem Druck immer mit einem Handy testen, ob der Code lesbar ist.</Notice>
        </>
      )}

      {el.type === "table" && (
        <>
          <Field label="Inhalt" hint="Eine Zeile pro Tabellenzeile, Spalten mit ; trennen. Erste Zeile = Kopfzeile.">
            <textarea className="input min-h-32 font-mono text-xs" value={(el.rows ?? []).map((r) => r.join(" ; ")).join("\n")} onChange={(e) => onChange({ rows: e.target.value.split("\n").map((l) => l.split(";").map((c) => c.trim())) })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Schrift (pt)" value={el.fontSize ?? 12} onChange={(fontSize) => onChange({ fontSize })} />
            <Field label="Kopfzeile"><input type="color" className="h-9 w-full rounded-lg" value={(el.headerFill ?? "#222e76").slice(0, 7)} onChange={(e) => onChange({ headerFill: e.target.value })} /></Field>
          </div>
        </>
      )}
    </div>
  );
}

function IconPicker({ value, onChange, allowNone }: { value?: string; onChange: (v: string | undefined) => void; allowNone?: boolean }) {
  return (
    <div className="grid grid-cols-7 gap-1">
      {allowNone && (
        <button className={cx("icon-btn size-9 text-xs", !value && "bg-brand-100 dark:bg-brand-500/20")} onClick={() => onChange(undefined)}>–</button>
      )}
      {Object.entries(ICONS).map(([name, Icon]) => (
        <button key={name} title={name} className={cx("icon-btn size-9", value === name && "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200")} onClick={() => onChange(name)}>
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}

function DocProps({ doc, commit, onBgImage, gridSize, setGridSize }: { doc: Poster; commit: (fn: (d: Poster) => Poster) => void; onBgImage: () => void; gridSize: number; setGridSize: (n: number) => void }) {
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  const fmt = FORMATS.find((f) => f.id === doc.formatId);
  const resize = (formatId: string, w: number, h: number) =>
    commit((d) => {
      const fx = w / d.width;
      const fy = h / d.height;
      const f = Math.min(fx, fy);
      return {
        ...d,
        formatId,
        width: w,
        height: h,
        elements: d.elements.map((e) => ({ ...e, x: e.x * fx, y: e.y * fy, w: e.w * f, h: e.h * f, fontSize: e.fontSize ? Math.round(e.fontSize * f * 10) / 10 : e.fontSize })),
        guides: d.guides.map((g) => ({ ...g, pos: g.pos * (g.axis === "x" ? fx : fy) })),
      };
    });
  return (
    <div className="space-y-4">
      <Field label="Format" hint="Beim Wechsel werden alle Elemente proportional angepasst.">
        <select
          className="input"
          value={doc.formatId}
          onChange={(e) => {
            const f = FORMATS.find((x) => x.id === e.target.value)!;
            const land = doc.width > doc.height;
            const [w, h] = land === f.w > f.h || f.w === f.h ? [f.w, f.h] : [f.h, f.w];
            if (f.id === "custom") commit((d) => ({ ...d, formatId: "custom" }));
            else resize(f.id, w, h);
          }}
        >
          {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Breite (mm)" value={doc.width} onChange={(w) => w > 10 && resize("custom", w, doc.height)} />
        <NumField label="Höhe (mm)" value={doc.height} onChange={(h) => h > 10 && resize("custom", doc.width, h)} />
      </div>
      <button className="btn-secondary w-full" onClick={() => resize(doc.formatId, doc.height, doc.width)}>Hoch-/Querformat tauschen</button>
      {!fmt?.digital && <NumField label="Beschnitt für Druck (mm)" value={doc.bleed} onChange={(bleed) => commit((d) => ({ ...d, bleed: Math.max(0, bleed) }))} />}
      <Field label="Hintergrund"><FillEditor fill={doc.background} onChange={(f) => commit((d) => ({ ...d, background: { ...d.background, ...f } }))} /></Field>
      <div className="flex gap-2">
        <button className="btn-secondary flex-1" onClick={onBgImage}><ImageIcon size={16} /> Hintergrundbild</button>
        {doc.background.image && <button className="btn-ghost" onClick={() => commit((d) => ({ ...d, background: { ...d.background, image: undefined } }))}>Entfernen</button>}
      </div>
      <Field label="Rastergröße">
        <select className="input" value={gridSize} onChange={(e) => setGridSize(+e.target.value)}>
          {[2, 5, 10, 20, 50].map((g) => <option key={g} value={g}>{g} mm</option>)}
        </select>
      </Field>
      <Field label="Veranstaltung">
        <select className="input" value={doc.eventId ?? ""} onChange={(e) => commit((d) => ({ ...d, eventId: e.target.value || undefined }))}>
          <option value="">Keine</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </Field>
      {doc.eventId && <Link className="text-sm text-brand-600" to={`/veranstaltungen/${doc.eventId}`}>Zur Veranstaltung →</Link>}
    </div>
  );
}

function AIPanel({
  doc,
  event,
  online,
  commit,
  previewPng,
  confirmReplace,
  aiText,
  setAiText,
  setSel,
}: {
  doc: Poster;
  event?: EventItem;
  online: boolean;
  commit: (fn: (d: Poster) => Poster) => void;
  previewPng: () => Promise<string>;
  confirmReplace: () => Promise<unknown>;
  aiText: string;
  setAiText: (t: string) => void;
  setSel: (s: string[]) => void;
}) {
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [palettes, setPalettes] = useState<{ name: string; colors: string[] }[]>([]);
  const [notes, setNotes] = useState("");
  useEffect(() => {
    void aiStatus("poster").then(setStatus);
  }, [online]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toastError(e, label);
    } finally {
      setBusy(null);
    }
  };

  const applyDesign = (r: { background: Poster["background"]; elements: PosterElement[]; notes: string }, label: string) => {
    commit((d) => ({ ...d, background: r.background, elements: r.elements }));
    setSel([]);
    setNotes(r.notes);
    void logHistory({ entity: "poster", entityId: doc.id, action: "update", label: `KI: ${label} (${doc.name})`, source: "ai", before: doc });
    toast(`${label} angewendet – mit „Rückgängig“ zurücknehmbar`, "success");
  };

  return (
    <div className="space-y-4">
      {status && !status.ok && (
        <Notice kind={online ? "warning" : "offline"}>
          KI nicht verfügbar: {status.reason} {online && <Link to="/einstellungen#ki" className="font-medium underline">Einrichten</Link>}
        </Notice>
      )}
      <Field label="Dein Wunsch an die KI">
        <textarea className="input min-h-20" value={wish} onChange={(e) => setWish(e.target.value)} placeholder="z. B. elegant, dunkel, mit viel Weißraum; Zielgruppe Eltern; Logo oben rechts" />
      </Field>
      <Notice kind="info">{event ? <>Verknüpft mit <strong>{event.name}</strong> – Daten werden übernommen.</> : "Keine Veranstaltung verknüpft (unter „Plakat“ wählbar)."}</Notice>
      <div className="grid gap-2">
        <button className="btn-primary" disabled={!!busy || !status?.ok} onClick={() => run("Plakatentwurf", async () => { if (!(await confirmReplace())) return; applyDesign(await aiDesignPoster(doc, event, wish), "Plakatentwurf"); })}>
          <Wand2 size={16} /> Komplettes Plakat entwerfen
        </button>
        <button className="btn-secondary" disabled={!!busy || !status?.ok || !doc.elements.length} onClick={() => run("Plakat verbessern", async () => applyDesign(await aiImprovePoster(doc, await previewPng(), event, wish), "Plakat verbessert"))}>
          <Sparkles size={16} /> Vorhandenes Plakat verbessern
        </button>
        <button className="btn-secondary" disabled={!!busy || !status?.ok} onClick={() => run("Texte", async () => setAiText(await aiSuggestTexts(event, wish)))}>
          <Type size={16} /> Texte formulieren
        </button>
        <button className="btn-secondary" disabled={!!busy || !status?.ok} onClick={() => run("Farben", async () => setPalettes(await aiSuggestColors(doc, wish)))}>
          <Palette size={16} /> Farben vorschlagen
        </button>
      </div>
      {busy && <Spinner label={`${busy} läuft…`} />}
      {notes && <Notice kind="info"><strong>Gestaltungsidee:</strong> {notes}</Notice>}
      {palettes.length > 0 && (
        <div className="space-y-2">
          <div className="label">Paletten (antippen zum Anwenden)</div>
          {palettes.map((p) => (
            <button
              key={p.name}
              className="w-full rounded-xl border border-slate-200 p-2 text-left hover:border-brand-400 dark:border-white/10"
              onClick={() =>
                commit((d) => ({
                  ...d,
                  background: { ...d.background, type: "linear", color: p.colors[0], color2: p.colors[1] ?? p.colors[0] },
                  elements: d.elements.map((e) =>
                    e.type === "text" ? { ...e, color: p.colors[3] ?? e.color } : e.type === "shape" ? { ...e, fill: { type: "solid", color: p.colors[2] } } : e.type === "icon" ? { ...e, color: p.colors[2] } : e,
                  ),
                }))
              }
            >
              <div className="mb-1 text-xs font-medium">{p.name}</div>
              <div className="flex gap-1">
                {p.colors.map((c) => <span key={c} className="h-6 flex-1 rounded" style={{ background: c }} />)}
              </div>
            </button>
          ))}
        </div>
      )}
      {aiText && (
        <div className="rounded-xl border border-slate-200 p-3 text-sm whitespace-pre-wrap dark:border-white/10">
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">KI-Antwort</span>
            <button className="icon-btn size-7" onClick={() => setAiText("")}><X size={14} /></button>
          </div>
          {aiText}
          <button className="btn-ghost mt-2 w-full" onClick={() => navigator.clipboard?.writeText(aiText).then(() => toast("Kopiert", "success"))}>
            <Copy size={14} /> Kopieren
          </button>
        </div>
      )}

      <div className="border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="label">Vorlagen ohne KI (offline)</div>
        <p className="mb-2 text-xs text-slate-500">Erzeugt ein Layout aus den Veranstaltungsdaten – keine KI, funktioniert immer.</p>
        <div className="grid grid-cols-3 gap-2">
          {(["klassisch", "modern", "minimal"] as const).map((k) => (
            <button
              key={k}
              className="btn-secondary px-2 text-xs capitalize"
              onClick={async () => {
                if (!(await confirmReplace())) return;
                const t = templateFromEvent(k, doc, event);
                commit((d) => ({ ...d, ...t }));
              }}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ExportDialog({ open, onClose, doc, buildSvg }: { open: boolean; onClose: () => void; doc: Poster; buildSvg: (bleed: number) => Promise<string> }) {
  const digital = isDigital(doc);
  const [fmt, setFmt] = useState<"pdf" | "png" | "jpg" | "svg">(digital ? "png" : "pdf");
  const [mode, setMode] = useState<"print" | "digital">(digital ? "digital" : "print");
  const [dpi, setDpi] = useState(300);
  const [bleed, setBleed] = useState(!digital);
  const [marks, setMarks] = useState(!digital);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ name: string; blob: Blob; note?: string } | null>(null);

  useEffect(() => {
    if (open) setResult(null);
  }, [open]);

  const px = mode === "digital" && digital ? { ...pxSize(doc), dpi: 96, capped: false } : exportPixelSize(doc, mode === "digital" ? 150 : dpi, mode === "print" && bleed);
  const useBleed = mode === "print" && bleed && doc.bleed > 0;
  const safeName = doc.name.replace(/[^\wäöüÄÖÜß\- ]+/g, "").trim() || "Plakat";

  const run = async () => {
    setBusy(true);
    try {
      const b = useBleed ? doc.bleed : 0;
      const svg = await buildSvg(b);
      let blob: Blob;
      let note: string | undefined;
      if (fmt === "svg") blob = new Blob([svg], { type: "image/svg+xml" });
      else {
        const canvas = await svgToCanvas(svg, px.w, px.h, fmt === "png" && mode === "digital" ? undefined : "#ffffff");
        if (fmt === "png") blob = await canvasToBlob(canvas, "image/png");
        else if (fmt === "jpg") blob = await canvasToBlob(canvas, "image/jpeg", 0.93);
        else blob = await pdfFromCanvas(canvas, doc.width + 2 * b, doc.height + 2 * b, useBleed && marks ? { bleed: b } : undefined);
        if (px.capped) note = `Auflösung wurde auf ${px.dpi} dpi begrenzt (Speichergrenze des Geräts). Für größere Drucke SVG exportieren – es ist verlustfrei skalierbar.`;
      }
      setResult({ name: `${safeName}.${fmt}`, blob, note });
    } catch (e) {
      toastError(e, "Export fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Plakat exportieren"
      footer={
        result ? (
          <>
            <button className="btn-secondary" onClick={async () => { const ok = await shareBlob(result.name, result.blob).catch(() => false); if (!ok) toast("Teilen wird auf diesem Gerät nicht unterstützt – bitte herunterladen.", "warning"); }}>
              <Share2 size={16} /> Teilen / AirDrop
            </button>
            <button className="btn-primary" onClick={() => downloadBlob(result.name, result.blob)}>
              <Download size={16} /> Herunterladen
            </button>
          </>
        ) : (
          <button className="btn-primary" onClick={run} disabled={busy}>
            {busy ? <Spinner label="Wird erstellt…" /> : <><Download size={16} /> Erstellen</>}
          </button>
        )
      }
    >
      <div className="space-y-4">
        <Field label="Dateiformat">
          <Segmented value={fmt} onChange={(v) => { setFmt(v); setResult(null); }} options={[{ value: "pdf", label: "PDF" }, { value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "svg", label: "SVG" }]} />
        </Field>
        {fmt !== "svg" && (
          <Field label="Ausgabe">
            <Segmented value={mode} onChange={(v) => { setMode(v); setResult(null); }} options={[{ value: "print", label: "Druckoptimiert" }, { value: "digital", label: "Digital" }]} />
          </Field>
        )}
        {mode === "print" && fmt !== "svg" && (
          <>
            <Field label="Auflösung">
              <select className="input" value={dpi} onChange={(e) => { setDpi(+e.target.value); setResult(null); }}>
                <option value={150}>150 dpi (Großformat aus Entfernung)</option>
                <option value={300}>300 dpi (Standarddruck)</option>
              </select>
            </Field>
            {doc.bleed > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={bleed} onChange={(e) => { setBleed(e.target.checked); setResult(null); }} /> Beschnitt ({doc.bleed} mm) einbeziehen</label>}
            {fmt === "pdf" && bleed && doc.bleed > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={marks} onChange={(e) => { setMarks(e.target.checked); setResult(null); }} /> Schnittmarken</label>}
          </>
        )}
        <p className="text-sm text-slate-500">
          {fmt === "svg" ? "Vektorformat – verlustfrei skalierbar, ideal für Druckereien und Weiterbearbeitung." : `Ergebnis: ${px.w} × ${px.h} Pixel${mode === "print" ? ` bei ${px.dpi} dpi` : ""}.`}
          {fmt === "pdf" && " PDF in RGB; für professionellen Offsetdruck ggf. von der Druckerei in CMYK umwandeln lassen."}
        </p>
        {result && (
          <Notice kind="info">
            <strong>{result.name}</strong> ist bereit ({(result.blob.size / 1024 / 1024).toFixed(1)} MB).
            {result.note && <div className="mt-1">{result.note}</div>}
          </Notice>
        )}
      </div>
    </Modal>
  );
}
