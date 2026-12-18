import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  BrickWall,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Footprints,
  Grid3x3,
  Group,
  Hand,
  Image as ImageIcon,
  Layers,
  Library,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Move3d,
  MousePointer2,
  Orbit,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Ungroup,
  Unlock,
  View,
  X,
} from "lucide-react";
import { db, uid } from "../../lib/db";
import { touchRecent, useSettings, saveSettings } from "../../lib/settings";
import type { FloorPlan, LibraryItem, PlanLayer, PlanObject, Room, Shape3D, Unit, Wall } from "../../lib/types";
import { BASE_CATEGORIES, UNIT_LABEL, allLibraryItems, fmtLen, fromCm, objectFromLibrary, roomWalls, saveFloorplan, toCm } from "../../lib/floorplan";
import { logHistory } from "../../lib/history";
import { downloadBlob, pickFiles, readFileAsDataURL, shareBlob } from "../../lib/download";
import { renderPdfPages } from "../../lib/files";
import { buildBackupBytes } from "../../lib/backup";
import { canvasToBlob, pdfFromCanvas, svgToCanvas } from "../../lib/poster";
import { toast, toastError } from "../../lib/toast";
import { aiStatus, dataUrlToAttachment, type AIAttachment } from "../../lib/ai/providers";
import { analyzeSpace, applyAnalysis, type AnalysisResult } from "../../lib/ai/floorplan";
import { Field, Modal, Notice, NotAvailable, Segmented, Spinner, cx, useConfirm, useOnline } from "../../components/ui";
import { Scene3D, type Scene3DHandle, type View3DMode } from "./Scene3D";
import { PlanPreview } from "./PlanPreview";

export default function FloorplanEditorPage() {
  const { id = "" } = useParams();
  const plan = useLiveQuery(() => db.floorplans.get(id), [id]);
  useEffect(() => {
    if (id) void touchRecent("floorplan", id);
  }, [id]);
  if (plan === undefined) return <div className="p-8"><Spinner label="Grundriss wird geladen…" /></div>;
  return <Editor key={plan.id} initial={plan} />;
}

type Tool = "select" | "pan" | "wall" | "room" | "measure";
type Drag =
  | { mode: "move"; start: P; orig: Map<string, { x: number; y: number }>; origWalls: Map<string, Wall>; origRooms: Map<string, Room> }
  | { mode: "rotate"; id: string }
  | { mode: "resize"; id: string; start: P; orig: PlanObject }
  | { mode: "wallEnd"; id: string; end: 1 | 2 }
  | { mode: "pan"; startClient: P; startView: View }
  | { mode: "draw"; start: P };
interface P {
  x: number;
  y: number;
}
interface View {
  x: number;
  y: number;
  s: number; // Pixel pro cm
}

const MAX_UNDO = 100;

function Editor({ initial }: { initial: FloorPlan }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const confirm = useConfirm();
  const online = useOnline();
  const { settings } = useSettings();
  const [plan, setPlan] = useState<FloorPlan>(initial);
  const [past, setPast] = useState<FloorPlan[]>([]);
  const [future, setFuture] = useState<FloorPlan[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>("select");
  const [snap, setSnap] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [viewMode, setViewMode] = useState<"2d" | "3d" | "split">("2d");
  const [mode3d, setMode3d] = useState<View3DMode>("orbit");
  const [tmode, setTmode] = useState<"translate" | "rotate">("translate");
  const [autoRotate, setAutoRotate] = useState(false);
  const [panel, setPanel] = useState<"lib" | "props" | "layers" | "ai" | "plan">(params.get("ki") ? "ai" : "lib");
  const [panelOpen, setPanelOpen] = useState(true);
  const [activeLayer, setActiveLayer] = useState(initial.layers[1]?.id ?? initial.layers[0]?.id);
  const [roomWithWalls, setRoomWithWalls] = useState(true);
  const [draft, setDraft] = useState<{ a: P; b: P } | null>(null);
  const [measure, setMeasure] = useState<{ a: P; b: P } | null>(null);
  const [view, setView] = useState<View>({ x: -50, y: -50, s: 0.5 });
  const [exportOpen, setExportOpen] = useState(false);
  const [panoPoint, setPanoPoint] = useState<P | undefined>(undefined);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const scene = useRef<Scene3DHandle>(null);
  const clipboard = useRef<PlanObject[]>([]);
  const loggedOnce = useRef(false);
  const unit = plan.unit;

  // Speichern (verzögert)
  useEffect(() => {
    if (plan === initial) return;
    const t = setTimeout(async () => {
      try {
        await saveFloorplan(plan);
        if (!loggedOnce.current) {
          loggedOnce.current = true;
          await logHistory({ entity: "floorplan", entityId: plan.id, action: "update", label: `Grundriss bearbeitet: ${plan.name}`, source: "user", before: initial, after: plan });
        }
      } catch (e) {
        toastError(e, "Speichern fehlgeschlagen");
      }
    }, 600);
    return () => clearTimeout(t);
  }, [plan, initial]);

  const commit = useCallback((fn: (p: FloorPlan) => FloorPlan) => {
    setPlan((cur) => {
      const n = fn(cur);
      if (n === cur) return cur;
      setPast((p) => [...p.slice(-MAX_UNDO + 1), cur]);
      setFuture([]);
      return n;
    });
  }, []);
  const live = (fn: (p: FloorPlan) => FloorPlan) => setPlan(fn);
  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [plan, ...f]);
    setPlan(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, plan]);
    setPlan(future[0]);
    setFuture((f) => f.slice(1));
  };

  const layerOf = (id: string) => plan.layers.find((l) => l.id === id);
  const isVisible = (layerId: string) => layerOf(layerId)?.visible !== false;
  const isLocked = (layerId: string) => !!layerOf(layerId)?.locked;
  const selObjects = plan.objects.filter((o) => sel.includes(o.id));
  const selWalls = plan.walls.filter((w) => sel.includes(w.id));
  const selRooms = plan.rooms.filter((r) => sel.includes(r.id));
  const single = sel.length === 1 ? selObjects[0] ?? null : null;

  // ---------- Ansicht ----------
  const fit = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    const s = Math.min(el.clientWidth / (plan.width + 100), el.clientHeight / (plan.depth + 100));
    setView({ s, x: -(el.clientWidth / s - plan.width) / 2, y: -(el.clientHeight / s - plan.depth) / 2 });
  }, [plan.width, plan.depth]);
  useEffect(() => {
    const t = setTimeout(fit, 30);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    const el = boxRef.current;
    if (!el) return;
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    setView((v) => {
      const s = Math.min(8, Math.max(0.02, v.s * factor));
      const wx = v.x + px / v.s;
      const wy = v.y + py / v.s;
      return { s, x: wx - px / s, y: wy - py / s };
    });
  };

  const toCmPt = (e: { clientX: number; clientY: number }): P => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.s, y: view.y + (e.clientY - r.top) / view.s };
  };
  const g = (v: number) => (snap ? Math.round(v / (plan.gridSize / 2)) * (plan.gridSize / 2) : Math.round(v));
  const snapAngle = (a: P, b: P, free: boolean): P => {
    if (free) return b;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  };

  // ---------- Zeiger ----------
  const pinch = useRef<{ d: number; s: number; pointers: Map<number, P> }>({ d: 0, s: 1, pointers: new Map() });

  const onPointerDown = (e: React.PointerEvent) => {
    pinch.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current.pointers.size === 2) {
      const [a, b] = [...pinch.current.pointers.values()];
      pinch.current.d = Math.hypot(a.x - b.x, a.y - b.y);
      pinch.current.s = view.s;
      drag.current = null;
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toCmPt(e);
    const t = e.target as Element;
    const handle = t.closest("[data-handle]")?.getAttribute("data-handle");
    const id = t.closest("[data-oid]")?.getAttribute("data-oid");

    if (tool === "pan" || e.button === 1) {
      drag.current = { mode: "pan", startClient: { x: e.clientX, y: e.clientY }, startView: view };
      return;
    }
    if (tool === "wall" || tool === "room" || tool === "measure") {
      const s = { x: g(p.x), y: g(p.y) };
      drag.current = { mode: "draw", start: s };
      setDraft({ a: s, b: s });
      return;
    }
    if (handle) {
      setPast((pp) => [...pp, plan]);
      setFuture([]);
      if (handle === "rot" && single) drag.current = { mode: "rotate", id: single.id };
      else if (handle === "size" && single) drag.current = { mode: "resize", id: single.id, start: p, orig: single };
      else if (handle.startsWith("w1:") || handle.startsWith("w2:")) drag.current = { mode: "wallEnd", id: handle.slice(3), end: handle.startsWith("w1") ? 1 : 2 };
      return;
    }
    if (id) {
      const obj = plan.objects.find((o) => o.id === id);
      const wall = plan.walls.find((w) => w.id === id);
      const room = plan.rooms.find((r) => r.id === id);
      const layerId = obj?.layerId ?? wall?.layerId ?? room?.layerId ?? "";
      let ids = obj?.groupId ? plan.objects.filter((o) => o.groupId === obj.groupId).map((o) => o.id) : [id];
      if (e.shiftKey) ids = sel.includes(id) ? sel.filter((s) => !ids.includes(s)) : [...sel, ...ids];
      else if (sel.includes(id)) ids = sel;
      setSel(ids);
      setPanel("props");
      if (isLocked(layerId) || obj?.locked) return;
      setPast((pp) => [...pp, plan]);
      setFuture([]);
      drag.current = {
        mode: "move",
        start: p,
        orig: new Map(plan.objects.filter((o) => ids.includes(o.id) && !o.locked).map((o) => [o.id, { x: o.x, y: o.y }])),
        origWalls: new Map(plan.walls.filter((w) => ids.includes(w.id)).map((w) => [w.id, w])),
        origRooms: new Map(plan.rooms.filter((r) => ids.includes(r.id)).map((r) => [r.id, r])),
      };
      return;
    }
    // leere Fläche: Auswahl aufheben und Ansicht verschieben
    setSel([]);
    drag.current = { mode: "pan", startClient: { x: e.clientX, y: e.clientY }, startView: view };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pinch.current.pointers.has(e.pointerId)) pinch.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current.pointers.size === 2) {
      const [a, b] = [...pinch.current.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = svgRef.current!.getBoundingClientRect();
      const target = Math.min(8, Math.max(0.02, pinch.current.s * (d / pinch.current.d)));
      zoomAt(target / view.s, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      return;
    }
    const d = drag.current;
    if (!d) return;
    const p = toCmPt(e);
    if (d.mode === "pan") {
      setView({ ...d.startView, x: d.startView.x - (e.clientX - d.startClient.x) / d.startView.s, y: d.startView.y - (e.clientY - d.startClient.y) / d.startView.s });
    } else if (d.mode === "draw") {
      let b = { x: g(p.x), y: g(p.y) };
      if (tool === "wall") b = snapAngle(d.start, b, e.shiftKey);
      setDraft({ a: d.start, b });
    } else if (d.mode === "move") {
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      const first = [...d.orig.values()][0];
      const sdx = first ? g(first.x + dx) - first.x : snap ? g(dx) : dx;
      const sdy = first ? g(first.y + dy) - first.y : snap ? g(dy) : dy;
      live((pl) => ({
        ...pl,
        objects: pl.objects.map((o) => (d.orig.has(o.id) ? { ...o, x: d.orig.get(o.id)!.x + sdx, y: d.orig.get(o.id)!.y + sdy } : o)),
        walls: pl.walls.map((w) => {
          const o = d.origWalls.get(w.id);
          return o ? { ...w, x1: o.x1 + sdx, y1: o.y1 + sdy, x2: o.x2 + sdx, y2: o.y2 + sdy } : w;
        }),
        rooms: pl.rooms.map((r) => {
          const o = d.origRooms.get(r.id);
          return o ? { ...r, x: o.x + sdx, y: o.y + sdy } : r;
        }),
      }));
    } else if (d.mode === "rotate") {
      live((pl) => ({
        ...pl,
        objects: pl.objects.map((o) => {
          if (o.id !== d.id) return o;
          let a = (Math.atan2(p.y - o.y, p.x - o.x) * 180) / Math.PI + 90;
          a = e.shiftKey ? a : Math.round(a / 15) * 15;
          return { ...o, rotation: ((a % 360) + 360) % 360 };
        }),
      }));
    } else if (d.mode === "resize") {
      const o = d.orig;
      const a = (-o.rotation * Math.PI) / 180;
      const lx = (p.x - o.x) * Math.cos(a) - (p.y - o.y) * Math.sin(a);
      const ly = (p.x - o.x) * Math.sin(a) + (p.y - o.y) * Math.cos(a);
      live((pl) => ({ ...pl, objects: pl.objects.map((x) => (x.id === o.id ? { ...x, w: Math.max(5, g(Math.abs(lx) * 2)), d: Math.max(5, g(Math.abs(ly) * 2)), estimated: false } : x)) }));
    } else if (d.mode === "wallEnd") {
      const q = { x: g(p.x), y: g(p.y) };
      live((pl) => ({ ...pl, walls: pl.walls.map((w) => (w.id === d.id ? (d.end === 1 ? { ...w, x1: q.x, y1: q.y } : { ...w, x2: q.x, y2: q.y }) : w)) }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pinch.current.pointers.delete(e.pointerId);
    const d = drag.current;
    drag.current = null;
    if (d?.mode === "draw" && draft) {
      const { a, b } = draft;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (tool === "wall" && len > 10) {
        const w: Wall = { id: uid(), x1: a.x, y1: a.y, x2: b.x, y2: b.y, thickness: 20, height: 300, color: "#e2e8f0", layerId: plan.layers[0].id };
        commit((pl) => ({ ...pl, walls: [...pl.walls, w] }));
        setSel([w.id]);
      } else if (tool === "room" && Math.abs(b.x - a.x) > 20 && Math.abs(b.y - a.y) > 20) {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const dd = Math.abs(b.y - a.y);
        const r: Room = { id: uid(), name: `Raum ${plan.rooms.length + 1}`, x, y, w, d: dd, color: "#c7d2fe", layerId: plan.layers[0].id };
        commit((pl) => ({ ...pl, rooms: [...pl.rooms, r], walls: roomWithWalls ? [...pl.walls, ...roomWalls(x, y, w, dd, pl.layers[0].id)] : pl.walls }));
        setSel([r.id]);
      } else if (tool === "measure") setMeasure(len > 1 ? { a, b } : null);
      setDraft(null);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || !e.shiftKey) zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top);
  };

  // ---------- Aktionen ----------
  const addFromLibrary = (item: LibraryItem, at?: P) => {
    const el = boxRef.current;
    const c = at ?? (el ? { x: view.x + el.clientWidth / 2 / view.s, y: view.y + el.clientHeight / 2 / view.s } : { x: plan.width / 2, y: plan.depth / 2 });
    const layerId = item.category === "Architektur" || item.category === "Notausgänge" ? plan.layers[0].id : activeLayer;
    const o = objectFromLibrary(item, g(c.x), g(c.y), layerId);
    commit((pl) => ({ ...pl, objects: [...pl.objects, o] }));
    setSel([o.id]);
  };

  const removeSel = () => {
    if (!sel.length) return;
    commit((pl) => ({ ...pl, objects: pl.objects.filter((o) => !sel.includes(o.id)), walls: pl.walls.filter((w) => !sel.includes(w.id)), rooms: pl.rooms.filter((r) => !sel.includes(r.id)) }));
    setSel([]);
  };
  const duplicate = (src = selObjects) => {
    if (!src.length) return;
    const gmap = new Map<string, string>();
    const copies = src.map((o) => {
      let gid = o.groupId;
      if (gid) {
        if (!gmap.has(gid)) gmap.set(gid, uid());
        gid = gmap.get(gid);
      }
      return { ...o, id: uid(), x: o.x + plan.gridSize, y: o.y + plan.gridSize, groupId: gid, locked: false };
    });
    commit((pl) => ({ ...pl, objects: [...pl.objects, ...copies] }));
    setSel(copies.map((c) => c.id));
  };
  const patchObj = (id: string, patch: Partial<PlanObject>) => commit((pl) => ({ ...pl, objects: pl.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
  const patchWall = (id: string, patch: Partial<Wall>) => commit((pl) => ({ ...pl, walls: pl.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));
  const patchRoom = (id: string, patch: Partial<Room>) => commit((pl) => ({ ...pl, rooms: pl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const group = () => {
    if (selObjects.length < 2) return;
    const gid = uid();
    commit((pl) => ({ ...pl, objects: pl.objects.map((o) => (sel.includes(o.id) ? { ...o, groupId: gid } : o)) }));
  };
  const ungroup = () => commit((pl) => ({ ...pl, objects: pl.objects.map((o) => (sel.includes(o.id) ? { ...o, groupId: undefined } : o)) }));

  // Tastatur
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === "y") {
        e.preventDefault();
        redo();
      } else if (mod && k === "c") clipboard.current = selObjects;
      else if (mod && k === "v") {
        e.preventDefault();
        duplicate(clipboard.current);
      } else if (mod && k === "d") {
        e.preventDefault();
        duplicate();
      } else if (mod && k === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroup();
        else group();
      } else if (k === "delete" || k === "backspace") {
        e.preventDefault();
        removeSel();
      } else if (k === "escape") {
        setSel([]);
        setTool("select");
        setDraft(null);
      } else if (k === "r" && single && viewMode === "2d") patchObj(single.id, { rotation: (single.rotation + (e.shiftKey ? 15 : 90)) % 360 });
      else if (k.startsWith("arrow") && selObjects.length && mode3d === "orbit") {
        e.preventDefault();
        const st = e.shiftKey ? plan.gridSize : 1;
        const dx = k === "arrowleft" ? -st : k === "arrowright" ? st : 0;
        const dy = k === "arrowup" ? -st : k === "arrowdown" ? st : 0;
        commit((pl) => ({ ...pl, objects: pl.objects.map((o) => (sel.includes(o.id) && !o.locked ? { ...o, x: o.x + dx, y: o.y + dy } : o)) }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------- 2D-Darstellung ----------
  const vw = (boxRef.current?.clientWidth ?? 800) / view.s;
  const vh = (boxRef.current?.clientHeight ?? 600) / view.s;
  const px = 1 / view.s; // 1 Bildschirmpixel in cm
  const fs = 12 * px;

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const step = plan.gridSize * (plan.gridSize * view.s < 6 ? 4 : 1);
    const lines = [];
    for (let x = 0; x <= plan.width; x += step) lines.push(<line key={"x" + x} x1={x} x2={x} y1={0} y2={plan.depth} stroke="#94a3b8" strokeOpacity={x % (step * 5) === 0 ? 0.45 : 0.2} strokeWidth={px} />);
    for (let y = 0; y <= plan.depth; y += step) lines.push(<line key={"y" + y} y1={y} y2={y} x1={0} x2={plan.width} stroke="#94a3b8" strokeOpacity={y % (step * 5) === 0 ? 0.45 : 0.2} strokeWidth={px} />);
    return lines;
  }, [showGrid, plan.gridSize, plan.width, plan.depth, view.s, px]);

  const estimatedCount = plan.objects.filter((o) => o.estimated).length + plan.walls.filter((w) => w.estimated).length + plan.rooms.filter((r) => r.estimated).length;

  const canvas2d = (
    <div
      ref={boxRef}
      className={cx("relative h-full w-full overflow-hidden bg-slate-200 dark:bg-navy-950", tool === "pan" ? "cursor-grab" : tool !== "select" ? "cursor-crosshair" : "")}
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const libId = e.dataTransfer.getData("text/ak-lib");
        const item = (await allLibraryItems()).find((x) => x.id === libId);
        if (item) addFromLibrary(item, toCmPt(e));
      }}
    >
      <svg
        ref={svgRef}
        className="absolute inset-0 h-full w-full touch-none select-none"
        viewBox={`${view.x} ${view.y} ${vw} ${vh}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <rect x={0} y={0} width={plan.width} height={plan.depth} fill="#ffffff" />
        {plan.backgroundImage && (
          <image href={plan.backgroundImage} x={0} y={0} width={plan.width} height={plan.depth} opacity={plan.backgroundOpacity ?? 0.5} preserveAspectRatio="xMidYMid meet" pointerEvents="none" />
        )}
        {gridLines}
        {plan.rooms.filter((r) => isVisible(r.layerId)).map((r) => (
          <g key={r.id} data-oid={r.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={r.color} fillOpacity={0.35} stroke={sel.includes(r.id) ? "#7c3aed" : r.estimated ? "#f59e0b" : "none"} strokeWidth={2 * px} strokeDasharray={r.estimated ? `${6 * px} ${4 * px}` : undefined} />
            <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" fontSize={fs * 1.1} fill="#334155" pointerEvents="none">
              {r.name}
            </text>
            <text x={r.x + r.w / 2} y={r.y + r.d / 2 + fs * 1.3} textAnchor="middle" fontSize={fs * 0.9} fill="#64748b" pointerEvents="none">
              {r.estimated ? "≈ " : ""}
              {((r.w * r.d) / 10000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} m²
            </text>
          </g>
        ))}
        {plan.walls.filter((w) => isVisible(w.layerId)).map((w) => {
          const s = sel.includes(w.id);
          return (
            <g key={w.id} data-oid={w.id}>
              <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={s ? "#7c3aed" : "#334155"} strokeWidth={w.thickness} strokeLinecap="square" strokeOpacity={w.estimated ? 0.65 : 1} />
              {w.estimated && <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="#f59e0b" strokeWidth={2 * px} strokeDasharray={`${6 * px} ${4 * px}`} pointerEvents="none" />}
              {(s || view.s > 0.6) && (
                <text x={(w.x1 + w.x2) / 2} y={(w.y1 + w.y2) / 2 - w.thickness / 2 - 4 * px} textAnchor="middle" fontSize={fs} fill={s ? "#7c3aed" : "#475569"} pointerEvents="none" stroke="#fff" strokeWidth={3 * px} paintOrder="stroke">
                  {fmtLen(Math.hypot(w.x2 - w.x1, w.y2 - w.y1), unit, w.estimated)}
                </text>
              )}
              {s && sel.length === 1 && (
                <>
                  <circle data-handle={`w1:${w.id}`} cx={w.x1} cy={w.y1} r={8 * px} fill="#fff" stroke="#7c3aed" strokeWidth={2 * px} />
                  <circle data-handle={`w2:${w.id}`} cx={w.x2} cy={w.y2} r={8 * px} fill="#fff" stroke="#7c3aed" strokeWidth={2 * px} />
                </>
              )}
            </g>
          );
        })}
        {plan.objects.filter((o) => isVisible(o.layerId)).map((o) => (
          <ObjectSymbol key={o.id} o={o} selected={sel.includes(o.id)} single={single?.id === o.id} px={px} fs={fs} unit={unit} />
        ))}
        {draft && tool === "wall" && (
          <g pointerEvents="none">
            <line x1={draft.a.x} y1={draft.a.y} x2={draft.b.x} y2={draft.b.y} stroke="#7c3aed" strokeWidth={20} strokeOpacity={0.5} />
            <text x={draft.b.x + 10 * px} y={draft.b.y - 10 * px} fontSize={fs * 1.2} fill="#7c3aed">{fmtLen(Math.hypot(draft.b.x - draft.a.x, draft.b.y - draft.a.y), unit)}</text>
          </g>
        )}
        {draft && tool === "room" && (
          <g pointerEvents="none">
            <rect x={Math.min(draft.a.x, draft.b.x)} y={Math.min(draft.a.y, draft.b.y)} width={Math.abs(draft.b.x - draft.a.x)} height={Math.abs(draft.b.y - draft.a.y)} fill="#7c3aed" fillOpacity={0.15} stroke="#7c3aed" strokeWidth={2 * px} />
            <text x={draft.b.x + 10 * px} y={draft.b.y - 10 * px} fontSize={fs * 1.2} fill="#7c3aed">
              {fmtLen(Math.abs(draft.b.x - draft.a.x), unit)} × {fmtLen(Math.abs(draft.b.y - draft.a.y), unit)}
            </text>
          </g>
        )}
        {(draft && tool === "measure" ? draft : measure) && (() => {
          const m = (draft && tool === "measure" ? draft : measure)!;
          return (
            <g pointerEvents="none">
              <line x1={m.a.x} y1={m.a.y} x2={m.b.x} y2={m.b.y} stroke="#0891b2" strokeWidth={2 * px} strokeDasharray={`${6 * px} ${3 * px}`} />
              <circle cx={m.a.x} cy={m.a.y} r={4 * px} fill="#0891b2" />
              <circle cx={m.b.x} cy={m.b.y} r={4 * px} fill="#0891b2" />
              <text x={(m.a.x + m.b.x) / 2} y={(m.a.y + m.b.y) / 2 - 8 * px} textAnchor="middle" fontSize={fs * 1.3} fill="#0e7490" fontWeight={700} stroke="#fff" strokeWidth={3 * px} paintOrder="stroke">
                {fmtLen(Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y), unit)}
              </text>
            </g>
          );
        })()}
        {panoPoint && viewMode !== "2d" && mode3d === "pano" && <circle cx={panoPoint.x} cy={panoPoint.y} r={10 * px} fill="#06b6d4" stroke="#fff" strokeWidth={2 * px} pointerEvents="none" />}
      </svg>
      {tool === "room" && (
        <label className="absolute top-3 left-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-sm shadow dark:border-white/10 dark:bg-navy-900/90">
          <input type="checkbox" className="accent-brand-600" checked={roomWithWalls} onChange={(e) => setRoomWithWalls(e.target.checked)} /> Raum mit Wänden anlegen
        </label>
      )}
      {/* Zoom-Steuerung */}
      <div className="absolute right-3 bottom-3 flex flex-col gap-1 rounded-xl border border-slate-200 bg-white/90 p-1 shadow dark:border-white/10 dark:bg-navy-900/90">
        <button className="icon-btn size-9" onClick={() => zoomAt(1.25)} title="Vergrößern"><Plus size={16} /></button>
        <button className="icon-btn size-9" onClick={() => zoomAt(0.8)} title="Verkleinern"><Minus size={16} /></button>
        <button className="icon-btn size-9" onClick={fit} title="Einpassen"><Maximize2 size={15} /></button>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-white/85 px-2 py-1 text-xs text-slate-600 shadow dark:bg-navy-900/85 dark:text-slate-300">
        {{ select: "Auswählen & verschieben · R = drehen", pan: "Ansicht verschieben", wall: "Wand ziehen · Umschalt = freier Winkel", room: "Rechteck ziehen für Raum", measure: "Strecke ziehen zum Messen" }[tool]} · Raster {fmtLen(plan.gridSize, unit)}
      </div>
    </div>
  );

  const canvas3d = (
    <Scene3D
      ref={scene}
      plan={plan}
      selected={sel}
      onSelect={(ids) => {
        setSel(ids);
        if (ids.length) setPanel("props");
      }}
      onObjectChange={(id, patch) => patchObj(id, patch)}
      mode={mode3d}
      transformMode={tmode}
      panoPoint={panoPoint}
      autoRotate={autoRotate}
    />
  );

  return (
    <div className="flex h-full flex-col">
      {/* Kopfleiste */}
      <div className="no-print flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-2 py-1.5 dark:border-white/5 dark:bg-navy-900/60">
        <button className="icon-btn" onClick={() => navigate("/grundrisse")} aria-label="Zurück"><ArrowLeft size={19} /></button>
        <input className="w-36 rounded-lg bg-transparent px-2 py-1 font-semibold outline-none focus:bg-slate-100 md:w-56 dark:focus:bg-white/5" value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} aria-label="Name" />
        <button className="icon-btn" onClick={undo} disabled={!past.length} title="Rückgängig (Strg+Z)"><Undo2 size={18} /></button>
        <button className="icon-btn" onClick={redo} disabled={!future.length} title="Wiederholen (Strg+Y)"><Redo2 size={18} /></button>
        <div className="mx-1 h-6 w-px bg-slate-200 dark:bg-white/10" />
        <Segmented
          size="sm"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { value: "2d", label: "2D" },
            { value: "3d", label: "3D" },
            { value: "split", label: "2D + 3D" },
          ]}
        />
        {viewMode !== "2d" && (
          <Segmented
            size="sm"
            value={mode3d}
            onChange={(m) => {
              setMode3d(m);
              if (m === "pano" && !panoPoint) setPanoPoint(single ? { x: single.x, y: single.y } : { x: plan.width / 2, y: plan.depth / 2 });
            }}
            options={[
              { value: "orbit", label: <Orbit size={15} />, title: "Umkreisen & bearbeiten" },
              { value: "walk", label: <Footprints size={15} />, title: "Begehung" },
              { value: "pano", label: <View size={15} />, title: "360°-Rundumblick" },
            ]}
          />
        )}
        {viewMode !== "2d" && mode3d === "orbit" && (
          <Segmented size="sm" value={tmode} onChange={setTmode} options={[{ value: "translate", label: <Move3d size={15} />, title: "Verschieben" }, { value: "rotate", label: <RotateCw size={15} />, title: "Drehen" }]} />
        )}
        {viewMode !== "2d" && mode3d === "pano" && (
          <>
            <button className={cx("btn-ghost min-h-8 px-2 text-xs", autoRotate && "text-brand-600")} onClick={() => setAutoRotate(!autoRotate)}>Auto-Drehen</button>
            {single && <button className="btn-ghost min-h-8 px-2 text-xs" onClick={() => setPanoPoint({ x: single.x, y: single.y })}>Standpunkt = Auswahl</button>}
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {estimatedCount > 0 && (
            <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" title="Von der KI geschätzte Maße – bitte prüfen">
              <AlertTriangle size={12} /> {estimatedCount} geschätzt
            </span>
          )}
          <button className="btn-primary" onClick={() => setExportOpen(true)}><Download size={16} /> Export</button>
          <button className="icon-btn" onClick={() => setPanelOpen(!panelOpen)} title="Seitenleiste"><SlidersHorizontal size={18} /></button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Werkzeuge */}
        <div className="no-print flex w-14 shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-white py-2 dark:border-white/5 dark:bg-navy-900/60">
          {(
            [
              ["select", <MousePointer2 size={19} />, "Auswahl"],
              ["pan", <Hand size={19} />, "Hand"],
              ["wall", <BrickWall size={19} />, "Wand"],
              ["room", <Square size={19} />, "Raum"],
              ["measure", <Ruler size={19} />, "Messen"],
            ] as [Tool, React.ReactNode, string][]
          ).map(([t, icon, label]) => (
            <button key={t} onClick={() => { setTool(t); if (viewMode === "3d") setViewMode("split"); }} className={cx("flex w-12 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px]", tool === t ? "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5")}>
              {icon}
              {label}
            </button>
          ))}
          <div className="my-1 h-px w-8 bg-slate-200 dark:bg-white/10" />
          <button className={cx("icon-btn", showGrid && "text-brand-600")} onClick={() => setShowGrid(!showGrid)} title="Raster"><Grid3x3 size={18} /></button>
          <button className={cx("icon-btn", snap && "text-brand-600")} onClick={() => setSnap(!snap)} title="Am Raster einrasten"><Magnet size={18} /></button>
          {sel.length > 0 && (
            <>
              <div className="my-1 h-px w-8 bg-slate-200 dark:bg-white/10" />
              <button className="icon-btn" onClick={() => duplicate()} title="Kopieren (Strg+D)"><Copy size={18} /></button>
              {selObjects.length > 1 && <button className="icon-btn" onClick={group} title="Gruppieren"><Group size={18} /></button>}
              {selObjects.some((o) => o.groupId) && <button className="icon-btn" onClick={ungroup} title="Gruppierung lösen"><Ungroup size={18} /></button>}
              <button className="icon-btn text-red-600" onClick={removeSel} title="Entfernen (Entf)"><Trash2 size={18} /></button>
            </>
          )}
        </div>

        {/* Zeichenflächen */}
        <div className={cx("min-w-0 flex-1", viewMode === "split" && "grid grid-rows-2 md:grid-cols-2 md:grid-rows-1")}>
          {viewMode !== "3d" && <div className="relative h-full min-h-0">{canvas2d}</div>}
          {viewMode !== "2d" && <div className="relative h-full min-h-0 border-slate-300 md:border-l dark:border-white/10">{canvas3d}</div>}
        </div>

        {/* Seitenleiste */}
        {panelOpen && (
          <aside className="no-print absolute inset-y-0 right-0 z-20 flex w-[min(92vw,330px)] shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl md:relative md:shadow-none dark:border-white/5 dark:bg-navy-900">
            <div className="flex items-center gap-1 border-b border-slate-200 p-2 dark:border-white/5">
              <Segmented
                size="sm"
                value={panel}
                onChange={setPanel}
                options={[
                  { value: "lib", label: <Library size={15} />, title: "Bibliothek" },
                  { value: "props", label: "Objekt" },
                  { value: "layers", label: <Layers size={15} />, title: "Ebenen" },
                  { value: "ai", label: <Sparkles size={15} />, title: "KI-Analyse" },
                  { value: "plan", label: "Plan" },
                ]}
              />
              <button className="icon-btn ml-auto size-8 md:hidden" onClick={() => setPanelOpen(false)}><X size={16} /></button>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto p-4">
              {panel === "lib" && <LibraryPanel onAdd={(i) => addFromLibrary(i)} customCats={settings.libraryCategories} layers={plan.layers} activeLayer={activeLayer} setActiveLayer={setActiveLayer} />}
              {panel === "props" && (
                <PropsPanel
                  objects={selObjects}
                  walls={selWalls}
                  rooms={selRooms}
                  unit={unit}
                  layers={plan.layers}
                  patchObj={patchObj}
                  patchWall={patchWall}
                  patchRoom={patchRoom}
                />
              )}
              {panel === "layers" && (
                <LayersPanel
                  layers={plan.layers}
                  counts={(id) => plan.objects.filter((o) => o.layerId === id).length + plan.walls.filter((w) => w.layerId === id).length}
                  onChange={(layers) => commit((pl) => ({ ...pl, layers }))}
                  onRemove={async (l) => {
                    if (plan.layers.length <= 1) return;
                    const ok = await confirm({ title: `Ebene „${l.name}“ löschen?`, text: "Enthaltene Objekte werden auf die erste Ebene verschoben.", confirmLabel: "Löschen", danger: true });
                    if (!ok) return;
                    const target = plan.layers.find((x) => x.id !== l.id)!.id;
                    commit((pl) => ({
                      ...pl,
                      layers: pl.layers.filter((x) => x.id !== l.id),
                      objects: pl.objects.map((o) => (o.layerId === l.id ? { ...o, layerId: target } : o)),
                      walls: pl.walls.map((o) => (o.layerId === l.id ? { ...o, layerId: target } : o)),
                      rooms: pl.rooms.map((o) => (o.layerId === l.id ? { ...o, layerId: target } : o)),
                    }));
                  }}
                  activeLayer={activeLayer}
                  setActiveLayer={setActiveLayer}
                />
              )}
              {panel === "ai" && <AIPanel plan={plan} online={online} onApply={(r, mode) => { commit((pl) => applyAnalysis(pl, r, mode)); void logHistory({ entity: "floorplan", entityId: plan.id, action: "update", label: `KI-Analyse übernommen: ${plan.name}`, source: "ai", before: plan }); setTimeout(fit, 50); toast("KI-Ergebnis übernommen – geschätzte Maße sind gelb gestrichelt markiert", "success"); }} />}
              {panel === "plan" && <PlanPanel plan={plan} commit={commit} setPlan={setPlan} />}
            </div>
          </aside>
        )}
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} plan={plan} scene={scene} ensure3d={() => viewMode === "2d" && setViewMode("split")} />
    </div>
  );
}

// ---------- 2D-Symbol ----------

function ObjectSymbol({ o, selected, single, px, fs, unit }: { o: PlanObject; selected: boolean; single: boolean; px: number; fs: number; unit: Unit }) {
  const round = o.shape === "roundtable" || o.shape === "cylinder" || o.shape === "plant";
  const stroke = selected ? "#7c3aed" : o.estimated ? "#d97706" : "#0f172a";
  const sw = (selected ? 2.5 : 1.2) * px;
  const dash = o.estimated ? `${6 * px} ${4 * px}` : undefined;
  const front = ["speaker", "light", "screen", "chair", "door"].includes(o.shape);
  return (
    <g data-oid={o.id} transform={`translate(${o.x} ${o.y}) rotate(${o.rotation})`} style={{ cursor: o.locked ? "not-allowed" : "move" }}>
      {round ? (
        <ellipse rx={o.w / 2} ry={o.d / 2} fill={o.color} fillOpacity={0.85} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
      ) : o.shape === "door" ? (
        <>
          <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} fill={o.color} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
          <path d={`M ${-o.w / 2} ${o.d / 2} A ${o.w} ${o.w} 0 0 0 ${o.w / 2} ${o.d / 2 + o.w}`} fill="none" stroke={stroke} strokeWidth={px} strokeDasharray={`${4 * px} ${3 * px}`} transform={`translate(0 0)`} opacity={0.6} />
        </>
      ) : o.shape === "window" ? (
        <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} fill="#e0f2fe" stroke="#0284c7" strokeWidth={sw * 1.5} strokeDasharray={dash} />
      ) : o.shape === "truss" ? (
        <>
          <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} fill="none" stroke={o.color === "#cbd5e1" ? "#64748b" : o.color} strokeWidth={sw * 1.5} strokeDasharray={dash} />
          <path d={trussPath(o)} stroke="#64748b" strokeWidth={px} />
        </>
      ) : (
        <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} rx={o.shape === "chair" ? 4 : 0} fill={o.color} fillOpacity={o.h <= 2 ? 0.4 : 0.85} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
      )}
      {front && <line x1={-o.w * 0.3} x2={o.w * 0.3} y1={o.d / 2} y2={o.d / 2} stroke="#f43f5e" strokeWidth={3 * px} pointerEvents="none" />}
      {Math.min(o.w, o.d) / px > 46 && (
        <text y={fs * 0.35} textAnchor="middle" fontSize={fs} fill="#ffffff" stroke="#0f172a" strokeWidth={3 * px} paintOrder="stroke" pointerEvents="none" transform={`rotate(${-o.rotation})`}>
          {o.name.length > 22 ? o.name.slice(0, 21) + "…" : o.name}
        </text>
      )}
      {o.locked && <circle cx={o.w / 2} cy={-o.d / 2} r={5 * px} fill="#f59e0b" pointerEvents="none" />}
      {single && !o.locked && (
        <>
          <text y={o.d / 2 + 18 * px} textAnchor="middle" fontSize={fs * 0.95} fill="#7c3aed" stroke="#fff" strokeWidth={3 * px} paintOrder="stroke" pointerEvents="none" transform={`rotate(${-o.rotation})`}>
            {fmtLen(o.w, unit, o.estimated)} × {fmtLen(o.d, unit, o.estimated)}
          </text>
          <line x1={0} x2={0} y1={-o.d / 2} y2={-o.d / 2 - 22 * px} stroke="#7c3aed" strokeWidth={1.5 * px} pointerEvents="none" />
          <circle data-handle="rot" cx={0} cy={-o.d / 2 - 26 * px} r={8 * px} fill="#7c3aed" stroke="#fff" strokeWidth={2 * px} style={{ cursor: "grab" }} />
          <rect data-handle="size" x={o.w / 2 - 7 * px} y={o.d / 2 - 7 * px} width={14 * px} height={14 * px} rx={3 * px} fill="#fff" stroke="#7c3aed" strokeWidth={2 * px} style={{ cursor: "nwse-resize" }} />
        </>
      )}
    </g>
  );
}

function trussPath(o: PlanObject): string {
  const n = Math.max(1, Math.round(Math.max(o.w, o.d) / 50));
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = -0.5 + (i + 0.5) / n;
    parts.push(o.w >= o.d ? `M ${t * o.w} ${-o.d / 2} L ${t * o.w + o.w / n / 2} ${o.d / 2}` : `M ${-o.w / 2} ${t * o.d} L ${o.w / 2} ${t * o.d + o.d / n / 2}`);
  }
  return parts.join(" ");
}

// ---------- Panels ----------

function LibraryPanel({ onAdd, customCats, layers, activeLayer, setActiveLayer }: { onAdd: (i: LibraryItem) => void; customCats: string[]; layers: PlanLayer[]; activeLayer: string; setActiveLayer: (id: string) => void }) {
  const items = useLiveQuery(() => allLibraryItems(), [], []);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const cats = [...BASE_CATEGORIES, ...customCats];
  const shown = items.filter((i) => (!cat || i.category === cat) && (!q || (i.name + i.category).toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-3">
      <input className="input" placeholder="Objekt suchen…" value={q} onChange={(e) => setQ(e.target.value)} />
      <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
        <option value="">Alle Kategorien ({items.length})</option>
        {cats.map((c) => (
          <option key={c} value={c}>
            {c} ({items.filter((i) => i.category === c).length})
          </option>
        ))}
      </select>
      <Field label="Neue Objekte auf Ebene">
        <select className="input" value={activeLayer} onChange={(e) => setActiveLayer(e.target.value)}>
          {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <div className="space-y-1">
        {shown.map((i) => (
          <button
            key={i.id}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("text/ak-lib", i.id)}
            onClick={() => onAdd(i)}
            className="flex w-full items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-2 text-left text-sm hover:border-brand-400 dark:border-white/10"
          >
            <span className="size-5 shrink-0 rounded" style={{ background: i.color, border: "1px solid #0002" }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{i.name}</span>
              <span className="block text-xs text-slate-500">
                {i.category} · {i.w}×{i.d}×{i.h} cm{i.custom ? " · eigenes" : ""}
              </span>
            </span>
            {i.custom && (
              <span
                role="button"
                className="icon-btn size-7 text-red-600"
                onClick={(e) => {
                  e.stopPropagation();
                  void db.library.delete(i.id);
                }}
              >
                <Trash2 size={13} />
              </span>
            )}
          </button>
        ))}
      </div>
      <button className="btn-secondary w-full" onClick={() => setCreateOpen(true)}><Plus size={16} /> Eigenes Objekt / Kategorie</button>
      <CustomObjectDialog open={createOpen} onClose={() => setCreateOpen(false)} cats={cats} />
    </div>
  );
}

const SHAPES: { value: Shape3D; label: string }[] = [
  { value: "box", label: "Quader" },
  { value: "cylinder", label: "Zylinder" },
  { value: "stage", label: "Bühne/Podest" },
  { value: "speaker", label: "Lautsprecher" },
  { value: "truss", label: "Traverse" },
  { value: "light", label: "Scheinwerfer" },
  { value: "table", label: "Tisch" },
  { value: "roundtable", label: "Runder Tisch" },
  { value: "chair", label: "Stuhl" },
  { value: "screen", label: "Leinwand/Wand" },
  { value: "stand", label: "Stativ" },
  { value: "door", label: "Tür" },
  { value: "window", label: "Fenster" },
  { value: "plant", label: "Pflanze" },
  { value: "person", label: "Person" },
];

function CustomObjectDialog({ open, onClose, cats }: { open: boolean; onClose: () => void; cats: string[] }) {
  const { settings } = useSettings();
  const [item, setItem] = useState<LibraryItem>({ id: "", name: "", category: cats[0], shape: "box", w: 100, d: 50, h: 100, color: "#7c3aed" });
  const [newCat, setNewCat] = useState("");
  const save = async () => {
    if (!item.name.trim()) return toast("Bitte einen Namen eingeben", "warning");
    let category = item.category;
    if (newCat.trim()) {
      category = newCat.trim();
      if (!settings.libraryCategories.includes(category) && !BASE_CATEGORIES.includes(category)) await saveSettings({ libraryCategories: [...settings.libraryCategories, category] });
    }
    await db.library.put({ ...item, id: "custom:" + uid(), category, custom: true });
    toast("Objekt zur Bibliothek hinzugefügt", "success");
    setNewCat("");
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Eigenes Bibliotheksobjekt" footer={<><button className="btn-secondary" onClick={onClose}>Abbrechen</button><button className="btn-primary" onClick={save}>Speichern</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><input className="input" value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })} placeholder="z. B. Unser Funkmikro-Koffer" /></Field>
        <Field label="Kategorie"><select className="input" value={item.category} onChange={(e) => setItem({ ...item, category: e.target.value })}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="…oder neue Kategorie"><input className="input" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="z. B. Bühnenbild" /></Field>
        <Field label="3D-Form"><select className="input" value={item.shape} onChange={(e) => setItem({ ...item, shape: e.target.value as Shape3D })}>{SHAPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
        <Field label="Farbe"><input type="color" className="h-10 w-full rounded-lg" value={item.color} onChange={(e) => setItem({ ...item, color: e.target.value })} /></Field>
        <Field label="Breite (cm)"><input type="number" className="input" value={item.w} onChange={(e) => setItem({ ...item, w: +e.target.value })} /></Field>
        <Field label="Tiefe (cm)"><input type="number" className="input" value={item.d} onChange={(e) => setItem({ ...item, d: +e.target.value })} /></Field>
        <Field label="Höhe (cm)"><input type="number" className="input" value={item.h} onChange={(e) => setItem({ ...item, h: +e.target.value })} /></Field>
        <Field label="Höhe über Boden (cm)"><input type="number" className="input" value={item.z ?? 0} onChange={(e) => setItem({ ...item, z: +e.target.value })} /></Field>
      </div>
      <p className="mt-3 text-xs text-slate-500">Weitere Inventar-Eigenschaften (z. B. Seriennummer, Leistung) kannst du pro Objekt im Notizfeld erfassen. Eine vollständige Inventarverwaltung ist für eine spätere Ausbaustufe vorgesehen.</p>
    </Modal>
  );
}

function LenInput({ label, cm, unit, onChange, estimated }: { label: string; cm: number; unit: Unit; onChange: (cm: number) => void; estimated?: boolean }) {
  return (
    <Field label={`${label} (${unit})${estimated ? " ≈" : ""}`}>
      <input type="number" step={unit === "m" ? 0.01 : 1} className={cx("input px-2", estimated && "border-amber-400 bg-amber-50 dark:bg-amber-500/10")} value={fromCm(cm, unit)} onChange={(e) => onChange(toCm(+e.target.value, unit))} />
    </Field>
  );
}

function PropsPanel({
  objects,
  walls,
  rooms,
  unit,
  layers,
  patchObj,
  patchWall,
  patchRoom,
}: {
  objects: PlanObject[];
  walls: Wall[];
  rooms: Room[];
  unit: Unit;
  layers: PlanLayer[];
  patchObj: (id: string, p: Partial<PlanObject>) => void;
  patchWall: (id: string, p: Partial<Wall>) => void;
  patchRoom: (id: string, p: Partial<Room>) => void;
}) {
  const total = objects.length + walls.length + rooms.length;
  if (total === 0) return <p className="text-sm text-slate-500">Ein Objekt, eine Wand oder einen Raum antippen, um Maße, Farbe und Ebene zu ändern. Neue Objekte kommen aus der Bibliothek.</p>;
  if (total > 1)
    return (
      <div className="space-y-3 text-sm">
        <p>{total} Elemente ausgewählt.</p>
        {objects.length > 0 && (
          <Field label="Farbe für alle Objekte">
            <input type="color" className="h-10 w-full rounded-lg" value={objects[0].color} onChange={(e) => objects.forEach((o) => patchObj(o.id, { color: e.target.value }))} />
          </Field>
        )}
        {objects.length > 0 && (
          <Field label="Ebene">
            <select className="input" value="" onChange={(e) => objects.forEach((o) => patchObj(o.id, { layerId: e.target.value }))}>
              <option value="">Verschieben nach…</option>
              {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
        )}
      </div>
    );
  const o = objects[0];
  const w = walls[0];
  const r = rooms[0];
  const est = (o?.estimated || w?.estimated || r?.estimated) ?? false;
  return (
    <div className="space-y-4">
      {est && (
        <Notice kind="warning">
          <strong>Geschätzte Maße.</strong> Diese Werte stammen aus der KI-Analyse und sind nicht gemessen. Bitte vor Ort prüfen.
          <button className="mt-2 flex items-center gap-1 font-semibold" onClick={() => (o ? patchObj(o.id, { estimated: false }) : w ? patchWall(w.id, { estimated: false }) : patchRoom(r.id, { estimated: false }))}>
            <CheckCircle2 size={14} /> Maße als geprüft markieren
          </button>
        </Notice>
      )}
      {o && (
        <>
          <Field label="Name"><input className="input" value={o.name} onChange={(e) => patchObj(o.id, { name: e.target.value })} /></Field>
          <div className="text-xs text-slate-500">{o.category}{o.confidence != null && ` · KI-Sicherheit ${Math.round(o.confidence * 100)} %`}</div>
          <div className="grid grid-cols-2 gap-2">
            <LenInput label="X" cm={o.x} unit={unit} onChange={(x) => patchObj(o.id, { x })} />
            <LenInput label="Y" cm={o.y} unit={unit} onChange={(y) => patchObj(o.id, { y })} />
            <LenInput label="Breite" cm={o.w} unit={unit} estimated={o.estimated} onChange={(v) => patchObj(o.id, { w: Math.max(1, v) })} />
            <LenInput label="Tiefe" cm={o.d} unit={unit} estimated={o.estimated} onChange={(v) => patchObj(o.id, { d: Math.max(1, v) })} />
            <LenInput label="Höhe" cm={o.h} unit={unit} estimated={o.estimated} onChange={(v) => patchObj(o.id, { h: Math.max(1, v) })} />
            <LenInput label="Über Boden" cm={o.z} unit={unit} onChange={(z) => patchObj(o.id, { z: Math.max(0, z) })} />
            <Field label="Drehung (°)"><input type="number" className="input px-2" value={Math.round(o.rotation)} onChange={(e) => patchObj(o.id, { rotation: ((+e.target.value % 360) + 360) % 360 })} /></Field>
            <Field label="Farbe"><input type="color" className="h-10 w-full rounded-lg" value={o.color} onChange={(e) => patchObj(o.id, { color: e.target.value })} /></Field>
          </div>
          <Field label="3D-Form"><select className="input" value={o.shape} onChange={(e) => patchObj(o.id, { shape: e.target.value as Shape3D })}>{SHAPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Field>
          <Field label="Ebene"><select className="input" value={o.layerId} onChange={(e) => patchObj(o.id, { layerId: e.target.value })}>{layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Notizen / Eigenschaften"><textarea className="input min-h-20" value={o.notes ?? ""} onChange={(e) => patchObj(o.id, { notes: e.target.value })} placeholder="z. B. Leistung 1000 W, Kanal 3, Seriennummer …" /></Field>
          <button className="btn-secondary w-full" onClick={() => patchObj(o.id, { locked: !o.locked })}>{o.locked ? <><Unlock size={16} /> Entsperren</> : <><Lock size={16} /> Sperren</>}</button>
        </>
      )}
      {w && (
        <>
          <div className="panel-title">Wand · {fmtLen(Math.hypot(w.x2 - w.x1, w.y2 - w.y1), unit, w.estimated)}</div>
          <LenInput
            label="Länge"
            cm={Math.hypot(w.x2 - w.x1, w.y2 - w.y1)}
            unit={unit}
            estimated={w.estimated}
            onChange={(len) => {
              const a = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
              patchWall(w.id, { x2: w.x1 + Math.cos(a) * len, y2: w.y1 + Math.sin(a) * len });
            }}
          />
          <div className="grid grid-cols-2 gap-2">
            <LenInput label="Stärke" cm={w.thickness} unit={unit} onChange={(thickness) => patchWall(w.id, { thickness: Math.max(1, thickness) })} />
            <LenInput label="Höhe" cm={w.height} unit={unit} estimated={w.estimated} onChange={(height) => patchWall(w.id, { height: Math.max(1, height) })} />
          </div>
          <Field label="Farbe"><input type="color" className="h-10 w-full rounded-lg" value={w.color} onChange={(e) => patchWall(w.id, { color: e.target.value })} /></Field>
        </>
      )}
      {r && (
        <>
          <Field label="Raumname"><input className="input" value={r.name} onChange={(e) => patchRoom(r.id, { name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <LenInput label="Breite" cm={r.w} unit={unit} estimated={r.estimated} onChange={(v) => patchRoom(r.id, { w: Math.max(10, v) })} />
            <LenInput label="Tiefe" cm={r.d} unit={unit} estimated={r.estimated} onChange={(v) => patchRoom(r.id, { d: Math.max(10, v) })} />
          </div>
          <p className="text-sm text-slate-500">Fläche: {r.estimated ? "≈ " : ""}{((r.w * r.d) / 10000).toLocaleString("de-DE", { maximumFractionDigits: 2 })} m²</p>
          <Field label="Farbe"><input type="color" className="h-10 w-full rounded-lg" value={r.color} onChange={(e) => patchRoom(r.id, { color: e.target.value })} /></Field>
        </>
      )}
    </div>
  );
}

function LayersPanel({ layers, onChange, onRemove, counts, activeLayer, setActiveLayer }: { layers: PlanLayer[]; onChange: (l: PlanLayer[]) => void; onRemove: (l: PlanLayer) => void; counts: (id: string) => number; activeLayer: string; setActiveLayer: (id: string) => void }) {
  return (
    <div className="space-y-2">
      {layers.map((l, i) => (
        <div key={l.id} className={cx("flex items-center gap-1 rounded-xl border px-2 py-1.5", activeLayer === l.id ? "border-brand-400" : "border-slate-200 dark:border-white/10")}>
          <input type="radio" className="accent-brand-600" checked={activeLayer === l.id} onChange={() => setActiveLayer(l.id)} title="Aktive Ebene für neue Objekte" />
          <input className="min-w-0 flex-1 bg-transparent px-1 text-sm outline-none" value={l.name} onChange={(e) => onChange(layers.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)))} />
          <span className="text-xs text-slate-500">{counts(l.id)}</span>
          <button className="icon-btn size-7" onClick={() => onChange(layers.map((x) => (x.id === l.id ? { ...x, visible: !x.visible } : x)))} title="Sichtbar">{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
          <button className="icon-btn size-7" onClick={() => onChange(layers.map((x) => (x.id === l.id ? { ...x, locked: !x.locked } : x)))} title="Sperren">{l.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
          {i > 0 && <button className="icon-btn size-7 text-red-600" onClick={() => onRemove(l)} title="Löschen"><Trash2 size={14} /></button>}
        </div>
      ))}
      <button className="btn-secondary w-full" onClick={() => onChange([...layers, { id: uid(), name: `Ebene ${layers.length + 1}`, visible: true, locked: false }])}><Plus size={16} /> Ebene hinzufügen</button>
      <p className="text-xs text-slate-500">Ausgeblendete Ebenen erscheinen weder in 2D noch in 3D noch im Export. Gesperrte Ebenen können nicht verschoben werden.</p>
    </div>
  );
}

function PlanPanel({ plan, commit, setPlan }: { plan: FloorPlan; commit: (fn: (p: FloorPlan) => FloorPlan) => void; setPlan: (p: FloorPlan) => void }) {
  const events = useLiveQuery(() => db.events.filter((e) => !e.deletedAt).toArray(), [], []);
  return (
    <div className="space-y-4">
      <Field label="Maßeinheit">
        <select className="input" value={plan.unit} onChange={(e) => setPlan({ ...plan, unit: e.target.value as Unit })}>
          {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <LenInput label="Fläche Breite" cm={plan.width} unit={plan.unit} onChange={(width) => commit((p) => ({ ...p, width: Math.max(100, width) }))} />
        <LenInput label="Fläche Tiefe" cm={plan.depth} unit={plan.unit} onChange={(depth) => commit((p) => ({ ...p, depth: Math.max(100, depth) }))} />
      </div>
      <Field label="Raster">
        <select className="input" value={plan.gridSize} onChange={(e) => setPlan({ ...plan, gridSize: +e.target.value })}>
          {[5, 10, 25, 50, 100].map((g) => <option key={g} value={g}>{fmtLen(g, plan.unit)}</option>)}
        </select>
      </Field>
      <Field label="Vorlage (Foto, Skizze oder PDF-Plan zum Nachzeichnen)">
        <div className="flex gap-2">
          <button
            className="btn-secondary flex-1"
            onClick={async () => {
              const [f] = await pickFiles("image/*,application/pdf");
              if (!f) return;
              const src = f.type === "application/pdf" ? (await renderPdfPages(f, 1, 2))[0] : await readFileAsDataURL(f);
              commit((p) => ({ ...p, backgroundImage: src }));
            }}
          >
            <ImageIcon size={16} /> Laden
          </button>
          {plan.backgroundImage && <button className="btn-ghost" onClick={() => commit((p) => ({ ...p, backgroundImage: undefined }))}>Entfernen</button>}
        </div>
      </Field>
      {plan.backgroundImage && (
        <Field label={`Deckkraft der Vorlage ${Math.round((plan.backgroundOpacity ?? 0.5) * 100)} %`}>
          <input type="range" min={0.05} max={1} step={0.05} className="w-full accent-brand-600" value={plan.backgroundOpacity ?? 0.5} onChange={(e) => setPlan({ ...plan, backgroundOpacity: +e.target.value })} />
          <span className="text-xs text-slate-500">Die Vorlage wird auf die Planfläche eingepasst. Stelle Breite/Tiefe so ein, dass sie dem echten Raum entspricht.</span>
        </Field>
      )}
      <Field label="Veranstaltung">
        <select className="input" value={plan.eventId ?? ""} onChange={(e) => setPlan({ ...plan, eventId: e.target.value || undefined })}>
          <option value="">Keine</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </Field>
      {plan.eventId && <Link to={`/veranstaltungen/${plan.eventId}`} className="text-sm text-brand-600">Zur Veranstaltung →</Link>}
      {plan.aiNotes && (
        <Field label="Hinweise aus der KI-Analyse">
          <textarea className="input min-h-28 text-xs" value={plan.aiNotes} onChange={(e) => setPlan({ ...plan, aiNotes: e.target.value })} />
        </Field>
      )}
      <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">
        {plan.walls.length} Wände · {plan.rooms.length} Räume · {plan.objects.length} Objekte
      </div>
    </div>
  );
}

function AIPanel({ plan, online, onApply }: { plan: FloorPlan; online: boolean; onApply: (r: AnalysisResult, mode: "replace" | "add") => void }) {
  const [files, setFiles] = useState<{ name: string; preview: string; att: AIAttachment }[]>([]);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; reason?: string } | null>(null);
  useEffect(() => {
    void aiStatus("floorplan").then(setStatus);
  }, [online]);

  const add = async () => {
    const list = await pickFiles("image/*,application/pdf", true);
    const out: typeof files = [];
    for (const f of list) {
      try {
        if (f.type === "application/pdf") {
          // PDF-Seiten als Bilder (zuverlässig bei allen Anbietern) + Original-PDF, wenn klein genug
          const pages = await renderPdfPages(f, 4, 1.8);
          pages.forEach((p, i) => out.push({ name: `${f.name} – Seite ${i + 1}`, preview: p, att: dataUrlToAttachment(p, `${f.name}-${i + 1}.png`) }));
        } else {
          const url = await readFileAsDataURL(f);
          const small = await shrink(url, 1600);
          out.push({ name: f.name, preview: small, att: dataUrlToAttachment(small, f.name) });
        }
      } catch (e) {
        toastError(e, `${f.name} konnte nicht gelesen werden`);
      }
    }
    setFiles((x) => [...x, ...out].slice(0, 12));
  };

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await analyzeSpace(
        files.map((f) => f.att),
        hint,
        { room: plan.layers[0].id, tech: plan.layers[1]?.id ?? plan.layers[0].id, seats: plan.layers[2]?.id ?? plan.layers[0].id },
      );
      setResult(r);
    } catch (e) {
      toastError(e, "KI-Analyse");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {status && !status.ok && (
        <Notice kind={online ? "warning" : "offline"}>
          KI-Analyse nicht verfügbar: {status.reason} {online && <Link to="/einstellungen#ki" className="font-medium underline">Einrichten</Link>}
        </Notice>
      )}
      <p className="text-sm text-slate-600 dark:text-slate-300">Lade Fotos (gern mehrere aus verschiedenen Blickwinkeln), Skizzen oder PDF-Grundrisse desselben Raumes hoch. Die KI setzt sie zu einem Grundriss zusammen.</p>
      <button className="btn-secondary w-full" onClick={add}><FileUp size={16} /> Fotos / PDF / Skizze hinzufügen</button>
      {files.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {files.map((f, i) => (
            <div key={i} className="group relative overflow-hidden rounded-lg border border-slate-200 dark:border-white/10">
              <img src={f.preview} alt={f.name} className="aspect-square w-full object-cover" />
              <button className="absolute top-1 right-1 rounded bg-black/60 p-0.5 text-white" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
      <Field label="Hinweise (optional)">
        <textarea className="input min-h-16" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="z. B. Raum ist ca. 20 m lang; Bühne an der Stirnseite; Foto 2 ist von der Tür aus" />
      </Field>
      <button className="btn-primary w-full" disabled={!files.length || busy || !status?.ok} onClick={run}>
        {busy ? <Spinner label="KI analysiert…" /> : <><Sparkles size={16} /> Analysieren</>}
      </button>
      <Notice kind="info">Maße aus Fotos sind immer Schätzungen. Sie werden als „≈“ und gelb gestrichelt markiert und lassen sich einzeln als geprüft bestätigen.</Notice>

      {result && (
        <div className="space-y-3 rounded-xl border border-brand-300 p-3 dark:border-brand-500/40">
          <div className="panel-title">{result.roomName}</div>
          <div className="aspect-[4/3] rounded-lg bg-slate-100 p-1 dark:bg-navy-950">
            <PlanPreview plan={applyAnalysis({ ...plan, walls: [], rooms: [], objects: [] }, result, "replace")} labels />
          </div>
          <p className="text-sm">
            {result.sizeEstimated ? "≈ " : ""}
            {fmtLen(result.width, plan.unit)} × {fmtLen(result.depth, plan.unit)} · {result.walls.length} Wände · {result.rooms.length} Räume · {result.objects.length} Objekte
          </p>
          {result.observations && <p className="text-sm text-slate-600 dark:text-slate-300">{result.observations}</p>}
          {result.scaleBasis && <p className="text-xs text-slate-500">Maßstab: {result.scaleBasis}</p>}
          {result.uncertainties.length > 0 && (
            <Notice kind="warning">
              <strong>Unsicher:</strong>
              <ul className="ml-4 list-disc">{result.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </Notice>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" onClick={() => { onApply(result, "replace"); setResult(null); }}>Plan ersetzen</button>
            <button className="btn-secondary" onClick={() => { onApply(result, "add"); setResult(null); }}>Hinzufügen</button>
          </div>
        </div>
      )}
    </div>
  );
}

async function shrink(dataUrl: string, max: number): Promise<string> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * f);
  c.height = Math.round(img.naturalHeight * f);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

function ExportDialog({ open, onClose, plan, scene, ensure3d }: { open: boolean; onClose: () => void; plan: FloorPlan; scene: React.RefObject<Scene3DHandle | null>; ensure3d: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ name: string; blob: Blob } | null>(null);
  useEffect(() => {
    if (open) setResult(null);
  }, [open]);
  const base = plan.name.replace(/[^\wäöüÄÖÜß\- ]+/g, "").trim() || "Grundriss";

  const svg2d = () => '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(<PlanPreview plan={plan} labels exportMode />);
  const png2d = async (maxPx = 4000) => {
    const f = maxPx / Math.max(plan.width, plan.depth);
    return svgToCanvas(svg2d(), Math.round(plan.width * f), Math.round(plan.depth * f), "#ffffff");
  };

  const run = async (kind: string, fn: () => Promise<{ name: string; blob: Blob }>) => {
    setBusy(kind);
    try {
      setResult(await fn());
    } catch (e) {
      toastError(e, "Export fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  };

  const need3d = async () => {
    ensure3d();
    for (let i = 0; i < 20 && !scene.current; i++) await new Promise((r) => setTimeout(r, 100));
    if (!scene.current) throw new Error("3D-Ansicht nicht verfügbar.");
    await new Promise((r) => setTimeout(r, 300));
    return scene.current;
  };

  const opts: { key: string; label: string; hint: string; fn: () => Promise<{ name: string; blob: Blob }> }[] = [
    {
      key: "pdf",
      label: "PDF (2D-Plan + Objektliste)",
      hint: "Zum Drucken und Weitergeben",
      fn: async () => {
        const { jsPDF } = await import("jspdf");
        const canvas = await png2d(3000);
        const land = plan.width >= plan.depth;
        const doc = new jsPDF({ orientation: land ? "landscape" : "portrait", unit: "mm", format: "a4" });
        const pw = doc.internal.pageSize.getWidth();
        const ph = doc.internal.pageSize.getHeight();
        doc.setFontSize(14);
        doc.text(plan.name, 12, 14);
        doc.setFontSize(8);
        doc.text(`Fläche ${fmtLen(plan.width, plan.unit)} × ${fmtLen(plan.depth, plan.unit)} · Erstellt mit AK Technik Plan · ${new Date().toLocaleDateString("de-DE")}`, 12, 19);
        const maxW = pw - 24;
        const maxH = ph - 34;
        const f = Math.min(maxW / canvas.width, maxH / canvas.height);
        doc.addImage(canvas.toDataURL("image/png"), "PNG", 12, 24, canvas.width * f, canvas.height * f);
        const est = plan.objects.some((o) => o.estimated) || plan.walls.some((w) => w.estimated);
        if (est) {
          doc.setTextColor(180, 83, 9);
          doc.text("Gestrichelte Elemente / ≈ = geschätzte Maße (KI) – vor Ort prüfen.", 12, ph - 6);
          doc.setTextColor(0);
        }
        // Objektliste
        doc.addPage("a4", "portrait");
        doc.setFontSize(13);
        doc.text("Objektliste", 12, 14);
        doc.setFontSize(8);
        let y = 22;
        const counts = new Map<string, { n: number; o: PlanObject }>();
        for (const o of plan.objects) {
          const k = `${o.category}|${o.name}|${o.w}|${o.d}|${o.h}`;
          counts.set(k, { n: (counts.get(k)?.n ?? 0) + 1, o });
        }
        doc.text("Anz.", 12, y);
        doc.text("Kategorie", 24, y);
        doc.text("Bezeichnung", 62, y);
        doc.text("B × T × H", 140, y);
        y += 5;
        for (const { n, o } of [...counts.values()].sort((a, b) => a.o.category.localeCompare(b.o.category))) {
          if (y > 285) {
            doc.addPage();
            y = 16;
          }
          doc.text(String(n), 12, y);
          doc.text(o.category.slice(0, 22), 24, y);
          doc.text(o.name.slice(0, 45), 62, y);
          doc.text(`${o.estimated ? "≈ " : ""}${fromCm(o.w, plan.unit)} × ${fromCm(o.d, plan.unit)} × ${fromCm(o.h, plan.unit)} ${plan.unit}`, 140, y);
          y += 4.5;
        }
        if (plan.aiNotes) {
          y += 6;
          doc.setFontSize(10);
          doc.text("Hinweise", 12, y);
          doc.setFontSize(8);
          doc.text(doc.splitTextToSize(plan.aiNotes, 185), 12, y + 5);
        }
        return { name: `${base}.pdf`, blob: doc.output("blob") };
      },
    },
    { key: "png", label: "PNG (2D-Grundriss)", hint: "Bild in hoher Auflösung", fn: async () => ({ name: `${base}.png`, blob: await canvasToBlob(await png2d(), "image/png") }) },
    { key: "svg", label: "SVG (2D-Grundriss, Vektor)", hint: "Für CAD/Grafikprogramme", fn: async () => ({ name: `${base}.svg`, blob: new Blob([svg2d()], { type: "image/svg+xml" }) }) },
    { key: "pdfA3", label: "PDF Großformat (nur Plan)", hint: "Plan seitenfüllend", fn: async () => { const c = await png2d(5000); return { name: `${base}-plan.pdf`, blob: await pdfFromCanvas(c, 420, (420 * c.height) / c.width) }; } },
    { key: "3dpng", label: "3D-Ansicht als Bild", hint: "Aktuelle Kameraperspektive", fn: async () => ({ name: `${base}-3d.png`, blob: await (await need3d()).screenshot() }) },
    { key: "glb", label: "3D-Modell (GLB)", hint: "Für Blender, SketchUp, Windows 3D-Viewer", fn: async () => ({ name: `${base}.glb`, blob: await (await need3d()).exportGLB() }) },
    { key: "usdz", label: "3D-Modell (USDZ)", hint: "Für iPad/iPhone AR Quick Look", fn: async () => ({ name: `${base}.usdz`, blob: await (await need3d()).exportUSDZ() }) },
    {
      key: "project",
      label: "Projektdatei (.akplan)",
      hint: "Vollständig bearbeitbar, für Import auf anderem Gerät",
      fn: async () => {
        const { bytes } = await buildBackupBytes({ floorplans: [plan as unknown as Record<string, unknown>] }, { kind: "export", label: plan.name });
        return { name: `${base}.akplan`, blob: new Blob([bytes as BlobPart], { type: "application/octet-stream" }) };
      },
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Grundriss exportieren"
      footer={
        result && (
          <>
            <button className="btn-secondary" onClick={async () => { const ok = await shareBlob(result.name, result.blob).catch(() => false); if (!ok) toast("Teilen wird hier nicht unterstützt – bitte herunterladen.", "warning"); }}>
              <Share2 size={16} /> Teilen / AirDrop
            </button>
            <button className="btn-primary" onClick={() => downloadBlob(result.name, result.blob)}>
              <Download size={16} /> {result.name} herunterladen
            </button>
          </>
        )
      }
    >
      <div className="grid gap-2 sm:grid-cols-2">
        {opts.map((o) => (
          <button key={o.key} disabled={!!busy} onClick={() => run(o.key, o.fn)} className="rounded-xl border border-slate-200 p-3 text-left transition hover:border-brand-400 dark:border-white/10">
            <div className="flex items-center gap-2 text-sm font-medium">
              {o.key.startsWith("3d") || o.key === "glb" || o.key === "usdz" ? <Box size={15} className="text-brand-600" /> : <Download size={15} className="text-brand-600" />}
              {o.label}
            </div>
            <div className="text-xs text-slate-500">{busy === o.key ? "Wird erstellt…" : o.hint}</div>
          </button>
        ))}
      </div>
      <div className="mt-4">
        <NotAvailable feature="360°-Panoramabild-Export" reason="Der Rundumblick ist in der App nutzbar; ein Export als Panoramabild folgt in einer späteren Version." />
      </div>
      {result && <Notice kind="info" className="mt-3"><strong>{result.name}</strong> ist bereit ({(result.blob.size / 1024).toFixed(0)} KB).</Notice>}
    </Modal>
  );
}

