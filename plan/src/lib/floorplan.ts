// Grundriss- und 3D-Planer: Objektbibliothek, Maßeinheiten, Anlegen/Speichern.
import { db, nowIso, uid } from "./db";
import { logHistory } from "./history";
import type { FloorPlan, LibraryItem, PlanObject, Unit } from "./types";

// ---------- Maßeinheiten (intern immer Zentimeter) ----------

export const UNIT_LABEL: Record<Unit, string> = { m: "Meter (einfache Maße)", cm: "Zentimeter", mm: "Millimeter" };
const FACTOR: Record<Unit, number> = { m: 0.01, cm: 1, mm: 10 };

export function fromCm(cm: number, unit: Unit): number {
  const v = cm * FACTOR[unit];
  return unit === "m" ? Math.round(v * 100) / 100 : unit === "cm" ? Math.round(v * 10) / 10 : Math.round(v);
}
export function toCm(v: number, unit: Unit): number {
  return v / FACTOR[unit];
}
export function fmtLen(cm: number, unit: Unit, estimated = false): string {
  return `${estimated ? "≈ " : ""}${fromCm(cm, unit).toLocaleString("de-DE")} ${unit}`;
}

// ---------- Objektbibliothek ----------

export const BASE_CATEGORIES = [
  "Bühnen",
  "Lautsprecher",
  "Mischpulte",
  "Mikrofone",
  "Licht",
  "Scheinwerfer",
  "Technik-Zentrale",
  "Traversen",
  "Kabel",
  "Stative",
  "Verstärker",
  "Controller",
  "Projektoren",
  "Leinwände",
  "Stromverteilung",
  "Tische",
  "Stühle",
  "Notausgänge",
  "Dekoration",
  "Architektur",
];

const I = (category: string, name: string, shape: LibraryItem["shape"], w: number, d: number, h: number, color: string, z = 0): LibraryItem => ({
  id: `${category}:${name}`,
  category,
  name,
  shape,
  w,
  d,
  h,
  z,
  color,
});

export const LIBRARY: LibraryItem[] = [
  I("Bühnen", "Bühnenpodest 2 × 1 m", "stage", 200, 100, 40, "#334155"),
  I("Bühnen", "Bühnenpodest 2 × 1 m (60 cm)", "stage", 200, 100, 60, "#334155"),
  I("Bühnen", "Bühne 6 × 4 m", "stage", 600, 400, 80, "#1e293b"),
  I("Bühnen", "Bühne 8 × 6 m", "stage", 800, 600, 100, "#1e293b"),
  I("Bühnen", "Treppe zur Bühne", "box", 100, 80, 60, "#475569"),
  I("Bühnen", "Rednerpult", "box", 60, 50, 115, "#78350f"),
  I("Bühnen", "Drumriser 3 × 2 m", "stage", 300, 200, 40, "#3f3f46"),
  I("Lautsprecher", "Fullrange-Box", "speaker", 50, 40, 80, "#111827"),
  I("Lautsprecher", "Subwoofer 18\"", "speaker", 70, 80, 60, "#0b0b0f"),
  I("Lautsprecher", "Monitor-Wedge", "speaker", 60, 45, 35, "#111827"),
  I("Lautsprecher", "Line-Array (geflogen)", "speaker", 100, 60, 150, "#111827", 450),
  I("Lautsprecher", "Säulenlautsprecher", "speaker", 30, 40, 200, "#111827"),
  I("Mischpulte", "Digitales Mischpult", "box", 100, 60, 20, "#1f2937", 75),
  I("Mischpulte", "Kompaktmischer", "box", 50, 45, 12, "#1f2937", 75),
  I("Mischpulte", "Stagebox", "box", 50, 30, 25, "#374151"),
  I("Mikrofone", "Gesangsmikrofon mit Stativ", "stand", 30, 30, 160, "#52525b"),
  I("Mikrofone", "Galgenstativ", "stand", 60, 40, 150, "#52525b"),
  I("Mikrofone", "Tischmikrofon", "box", 15, 15, 35, "#52525b", 75),
  I("Mikrofone", "Funkempfänger-Rack", "box", 50, 40, 20, "#27272a"),
  I("Licht", "Moving Head", "light", 40, 40, 60, "#18181b"),
  I("Licht", "LED-PAR", "light", 25, 25, 30, "#27272a"),
  I("Licht", "LED-Bar", "box", 100, 15, 15, "#27272a"),
  I("Licht", "Nebelmaschine", "box", 60, 30, 30, "#3f3f46"),
  I("Licht", "Hazer", "box", 50, 30, 30, "#3f3f46"),
  I("Scheinwerfer", "Verfolgerscheinwerfer", "light", 50, 120, 180, "#1c1917"),
  I("Scheinwerfer", "Profilscheinwerfer", "light", 30, 70, 40, "#1c1917"),
  I("Scheinwerfer", "Fresnel-Scheinwerfer", "light", 35, 40, 40, "#1c1917"),
  I("Technik-Zentrale", "FOH-Platz 3 × 2 m", "stage", 300, 200, 20, "#3730a3"),
  I("Technik-Zentrale", "19\"-Rack (12 HE)", "box", 60, 80, 70, "#111827"),
  I("Technik-Zentrale", "Technik-Tisch", "table", 180, 80, 75, "#334155"),
  I("Traversen", "Traverse 3 m", "truss", 300, 30, 30, "#cbd5e1", 400),
  I("Traversen", "Traverse 2 m", "truss", 200, 30, 30, "#cbd5e1", 400),
  I("Traversen", "Traversenturm 4 m", "truss", 40, 40, 400, "#cbd5e1"),
  I("Traversen", "Ground-Support-Fuß", "box", 80, 80, 10, "#94a3b8"),
  I("Kabel", "Kabelbrücke 1 m", "box", 100, 50, 8, "#facc15"),
  I("Kabel", "Kabelweg (Matte)", "box", 300, 30, 2, "#1f2937"),
  I("Kabel", "Multicore-Trommel", "cylinder", 60, 60, 50, "#ea580c"),
  I("Stative", "Boxenstativ", "stand", 120, 120, 200, "#52525b"),
  I("Stative", "Lichtstativ mit T-Bar", "stand", 150, 150, 350, "#52525b"),
  I("Stative", "Kurbelstativ", "stand", 150, 150, 450, "#52525b"),
  I("Verstärker", "Endstufe (Rack)", "box", 60, 50, 30, "#0f172a"),
  I("Verstärker", "Gitarrenverstärker", "speaker", 70, 30, 55, "#292524"),
  I("Verstärker", "Bassverstärker", "speaker", 60, 40, 100, "#292524"),
  I("Controller", "Lichtpult", "box", 90, 60, 15, "#1e1b4b", 75),
  I("Controller", "DMX-Controller", "box", 50, 30, 10, "#1e1b4b", 75),
  I("Controller", "Media-Server / Laptop", "box", 35, 25, 3, "#475569", 75),
  I("Projektoren", "Beamer (Decke)", "box", 40, 35, 15, "#e2e8f0", 280),
  I("Projektoren", "Beamer (Tisch)", "box", 40, 35, 15, "#e2e8f0", 75),
  I("Projektoren", "Großbildprojektor", "box", 70, 80, 30, "#cbd5e1", 120),
  I("Leinwände", "Leinwand 3 × 2 m", "screen", 300, 10, 200, "#f8fafc", 100),
  I("Leinwände", "Leinwand 4 × 3 m", "screen", 400, 10, 300, "#f8fafc", 100),
  I("Leinwände", "Rückprojektionsleinwand", "screen", 500, 10, 300, "#e2e8f0", 80),
  I("Leinwände", "LED-Wand 4 × 2,25 m", "screen", 400, 20, 225, "#020617", 100),
  I("Stromverteilung", "Stromverteiler 32 A", "box", 40, 30, 50, "#1d4ed8"),
  I("Stromverteilung", "Stromverteiler 63 A", "box", 60, 40, 80, "#1d4ed8"),
  I("Stromverteilung", "Steckdosenleiste", "box", 50, 8, 5, "#e5e7eb"),
  I("Stromverteilung", "Aggregat", "box", 200, 100, 120, "#16a34a"),
  I("Tische", "Tisch 160 × 80", "table", 160, 80, 75, "#a16207"),
  I("Tische", "Tisch 120 × 60", "table", 120, 60, 75, "#a16207"),
  I("Tische", "Stehtisch rund", "roundtable", 80, 80, 110, "#e5e7eb"),
  I("Tische", "Bankett-Tisch rund Ø 180", "roundtable", 180, 180, 75, "#f5f5f4"),
  I("Tische", "Bierzeltgarnitur", "table", 220, 50, 77, "#b45309"),
  I("Stühle", "Stuhl", "chair", 45, 50, 85, "#3730a3"),
  I("Stühle", "Stuhlreihe (10 Plätze)", "box", 500, 50, 85, "#3730a3"),
  I("Stühle", "Barhocker", "cylinder", 40, 40, 75, "#57534e"),
  I("Stühle", "Sofa", "box", 200, 90, 80, "#64748b"),
  I("Notausgänge", "Notausgang (Tür)", "door", 120, 15, 210, "#16a34a"),
  I("Notausgänge", "Fluchtweg (1,2 m)", "box", 120, 300, 1, "#22c55e"),
  I("Notausgänge", "Feuerlöscher", "cylinder", 20, 20, 60, "#dc2626"),
  I("Notausgänge", "Erste-Hilfe-Station", "box", 60, 40, 100, "#16a34a"),
  I("Dekoration", "Pflanze", "plant", 60, 60, 150, "#15803d"),
  I("Dekoration", "Bannerständer (Roll-up)", "screen", 85, 30, 200, "#7c3aed"),
  I("Dekoration", "Ballonbogen", "truss", 300, 30, 250, "#ec4899"),
  I("Dekoration", "Teppich", "box", 300, 200, 1, "#7f1d1d"),
  I("Dekoration", "Person (Maßstab)", "person", 50, 30, 175, "#f59e0b"),
  I("Architektur", "Tür", "door", 100, 15, 210, "#92400e"),
  I("Architektur", "Doppeltür", "door", 180, 15, 210, "#92400e"),
  I("Architektur", "Fenster", "window", 120, 15, 130, "#7dd3fc", 90),
  I("Architektur", "Säule", "cylinder", 40, 40, 300, "#d6d3d1"),
  I("Architektur", "Treppe", "box", 120, 300, 20, "#a8a29e"),
];

export function objectFromLibrary(item: LibraryItem, x: number, y: number, layerId: string): PlanObject {
  return {
    id: uid(),
    libId: item.id,
    name: item.name,
    category: item.category,
    shape: item.shape,
    x,
    y,
    z: item.z ?? 0,
    w: item.w,
    d: item.d,
    h: item.h,
    rotation: 0,
    color: item.color,
    layerId,
  };
}

export function blankFloorplan(patch: Partial<FloorPlan> = {}): FloorPlan {
  const now = nowIso();
  const layerId = uid();
  return {
    id: uid(),
    name: "Neuer Grundriss",
    unit: "cm",
    width: 2000,
    depth: 1500,
    gridSize: 50,
    walls: [],
    rooms: [],
    objects: [],
    layers: [
      { id: layerId, name: "Raum", visible: true, locked: false },
      { id: uid(), name: "Technik", visible: true, locked: false },
      { id: uid(), name: "Bestuhlung", visible: true, locked: false },
    ],
    guides: [],
    backgroundOpacity: 0.5,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

/** Rechteckiger Raum mit vier Wänden. */
export function roomWalls(x: number, y: number, w: number, d: number, layerId: string, estimated = false) {
  const t = 24;
  const h = 300;
  const c = "#e2e8f0";
  return [
    { id: uid(), x1: x, y1: y, x2: x + w, y2: y, thickness: t, height: h, color: c, layerId, estimated },
    { id: uid(), x1: x + w, y1: y, x2: x + w, y2: y + d, thickness: t, height: h, color: c, layerId, estimated },
    { id: uid(), x1: x + w, y1: y + d, x2: x, y2: y + d, thickness: t, height: h, color: c, layerId, estimated },
    { id: uid(), x1: x, y1: y + d, x2: x, y2: y, thickness: t, height: h, color: c, layerId, estimated },
  ];
}

export async function createFloorplan(patch: Partial<FloorPlan> = {}): Promise<FloorPlan> {
  const p = blankFloorplan(patch);
  if (!patch.walls) p.walls = roomWalls(100, 100, p.width - 200, p.depth - 200, p.layers[0].id);
  await db.floorplans.add(p);
  await logHistory({ entity: "floorplan", entityId: p.id, action: "create", label: `Grundriss erstellt: ${p.name}`, source: "user" });
  return p;
}

export async function saveFloorplan(p: FloorPlan) {
  await db.floorplans.put({ ...p, updatedAt: nowIso() });
}

export async function allLibraryItems(): Promise<LibraryItem[]> {
  const custom = await db.library.toArray();
  return [...LIBRARY, ...custom.map((c) => ({ ...c, custom: true }))];
}
