// KI-Analyse von Fotos, Skizzen und PDF-Grundrissen.
// Wichtig: Unsichere Maße werden nie als sicher ausgegeben, sondern als Schätzung markiert.
import { uid } from "../db";
import type { FloorPlan, PlanObject, Room, Shape3D, Wall } from "../types";
import { LIBRARY } from "../floorplan";
import { extractJson, runAI, type AIAttachment } from "./providers";

const TYPES: Record<string, { shape: Shape3D; category: string; color: string; lib?: string }> = {
  door: { shape: "door", category: "Architektur", color: "#92400e" },
  emergency_exit: { shape: "door", category: "Notausgänge", color: "#16a34a" },
  window: { shape: "window", category: "Architektur", color: "#7dd3fc" },
  column: { shape: "cylinder", category: "Architektur", color: "#d6d3d1" },
  stairs: { shape: "box", category: "Architektur", color: "#a8a29e" },
  stage: { shape: "stage", category: "Bühnen", color: "#1e293b" },
  speaker: { shape: "speaker", category: "Lautsprecher", color: "#111827" },
  mixer: { shape: "box", category: "Mischpulte", color: "#1f2937" },
  microphone: { shape: "stand", category: "Mikrofone", color: "#52525b" },
  light: { shape: "light", category: "Licht", color: "#18181b" },
  truss: { shape: "truss", category: "Traversen", color: "#cbd5e1" },
  table: { shape: "table", category: "Tische", color: "#a16207" },
  round_table: { shape: "roundtable", category: "Tische", color: "#e5e7eb" },
  chair: { shape: "chair", category: "Stühle", color: "#3730a3" },
  screen: { shape: "screen", category: "Leinwände", color: "#f8fafc" },
  projector: { shape: "box", category: "Projektoren", color: "#e2e8f0" },
  power: { shape: "box", category: "Stromverteilung", color: "#1d4ed8" },
  tech_area: { shape: "stage", category: "Technik-Zentrale", color: "#3730a3" },
  plant: { shape: "plant", category: "Dekoration", color: "#15803d" },
  fire_extinguisher: { shape: "cylinder", category: "Notausgänge", color: "#dc2626" },
  furniture: { shape: "box", category: "Dekoration", color: "#64748b" },
  other: { shape: "box", category: "Dekoration", color: "#94a3b8" },
};

export interface AnalysisResult {
  roomName: string;
  width: number;
  depth: number;
  height: number;
  sizeEstimated: boolean;
  walls: Wall[];
  rooms: Room[];
  objects: PlanObject[];
  observations: string;
  uncertainties: string[];
  scaleBasis: string;
}

const PROMPT = `Analysiere die beigefügten Bilder/Seiten. Sie zeigen DENSELBEN Raum bzw. dasselbe Gebäude aus unterschiedlichen Perspektiven, oder einen Grundriss/eine Skizze davon.
Kombiniere alle Ansichten zu EINER zusammenhängenden Draufsicht (2D-Grundriss).

Erkenne: Räume, Wände, Türen, Fenster, Raumaufteilung, Bühnen, Technikbereiche, Tische, Stühle, technische Ausstattung (Lautsprecher, Licht, Traversen, Leinwände, Projektoren, Mischpulte, Stromverteiler) und sichtbare Einrichtung.

Maße:
- Koordinaten und Maße in Zentimetern, Ursprung = obere linke Ecke des Raumes in der Draufsicht, x nach rechts, y nach unten.
- Nur wenn ein Maß eindeutig ablesbar ist (z. B. Bemaßung im Plan), setze "estimated": false.
- Alles, was du aus Fotos ableitest (z. B. über Normtüren 201 cm hoch, Stühle ca. 45 cm breit), ist eine Schätzung: "estimated": true.
- Wenn du etwas gar nicht bestimmen kannst, lasse es weg oder nenne es unter "uncertainties". Erfinde nichts.

Antworte ausschließlich mit JSON:
{
  "roomName": "…",
  "width": Zahl, "depth": Zahl, "height": Zahl|null, "sizeEstimated": true|false,
  "walls": [{"x1":0,"y1":0,"x2":0,"y2":0,"thickness":24,"estimated":true}],
  "rooms": [{"name":"…","x":0,"y":0,"w":0,"d":0,"estimated":true}],
  "objects": [{"type": eines von ${JSON.stringify(Object.keys(TYPES))}, "name":"…","x":0,"y":0,"w":0,"d":0,"h":0,"z":0,"rotation":0,"estimated":true,"confidence":0.0-1.0}],
  "observations": "Kurzbeschreibung auf Deutsch",
  "uncertainties": ["was unklar ist …"],
  "scaleBasis": "woran der Maßstab festgemacht wurde"
}
Objekte: x/y = Mittelpunkt. Türen und Fenster liegen auf den Wänden.`;

const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : d);

export async function analyzeSpace(attachments: AIAttachment[], hint: string, layerIds: { room: string; tech: string; seats: string }): Promise<AnalysisResult> {
  if (!attachments.length) throw new Error("Bitte mindestens ein Foto, eine Skizze oder ein PDF auswählen.");
  const text = await runAI("floorplan", {
    system: "Du bist Veranstaltungstechniker und Bauzeichner. Du arbeitest genau und kennzeichnest jede Unsicherheit ehrlich.",
    json: true,
    maxTokens: 32000,
    tier: "complex",
    messages: [{ role: "user", content: `${PROMPT}\n\nHinweise des Benutzers: ${hint || "keine"}`, attachments }],
  });
  const o = extractJson<Record<string, unknown>>(text);
  const width = Math.max(100, num(o.width, 1000));
  const depth = Math.max(100, num(o.depth, 800));
  const walls: Wall[] = (Array.isArray(o.walls) ? o.walls : []).slice(0, 200).map((w: Record<string, unknown>) => ({
    id: uid(),
    x1: num(w.x1),
    y1: num(w.y1),
    x2: num(w.x2),
    y2: num(w.y2),
    thickness: Math.max(5, num(w.thickness, 24)),
    height: num(o.height, 300) || 300,
    color: "#e2e8f0",
    layerId: layerIds.room,
    estimated: w.estimated !== false,
  }));
  const rooms: Room[] = (Array.isArray(o.rooms) ? o.rooms : []).slice(0, 50).map((r: Record<string, unknown>) => ({
    id: uid(),
    name: String(r.name ?? "Raum"),
    x: num(r.x),
    y: num(r.y),
    w: Math.max(10, num(r.w, 100)),
    d: Math.max(10, num(r.d, 100)),
    color: "#c7d2fe",
    layerId: layerIds.room,
    estimated: r.estimated !== false,
  }));
  const objects: PlanObject[] = (Array.isArray(o.objects) ? o.objects : []).slice(0, 400).map((r: Record<string, unknown>) => {
    const t = TYPES[String(r.type)] ?? TYPES.other;
    const lib = LIBRARY.find((l) => l.category === t.category && l.shape === t.shape);
    const layer = ["Stühle", "Tische"].includes(t.category) ? layerIds.seats : t.category === "Architektur" || t.category === "Notausgänge" ? layerIds.room : layerIds.tech;
    return {
      id: uid(),
      libId: lib?.id,
      name: String(r.name ?? lib?.name ?? r.type ?? "Objekt"),
      category: t.category,
      shape: t.shape,
      x: num(r.x, width / 2),
      y: num(r.y, depth / 2),
      z: num(r.z, lib?.z ?? 0),
      w: Math.max(5, num(r.w, lib?.w ?? 50)),
      d: Math.max(5, num(r.d, lib?.d ?? 50)),
      h: Math.max(1, num(r.h, lib?.h ?? 50)),
      rotation: num(r.rotation),
      color: t.color,
      layerId: layer,
      estimated: r.estimated !== false,
      confidence: Math.min(1, Math.max(0, num(r.confidence, 0.5))),
    };
  });
  return {
    roomName: String(o.roomName ?? "Erkannter Raum"),
    width,
    depth,
    height: num(o.height, 300),
    sizeEstimated: o.sizeEstimated !== false,
    walls,
    rooms,
    objects,
    observations: String(o.observations ?? ""),
    uncertainties: Array.isArray(o.uncertainties) ? o.uncertainties.map(String) : [],
    scaleBasis: String(o.scaleBasis ?? ""),
  };
}

export function applyAnalysis(plan: FloorPlan, r: AnalysisResult, mode: "replace" | "add"): FloorPlan {
  const margin = 100;
  const shift = <T extends { x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>(o: T): T => ({
    ...o,
    ...(o.x !== undefined ? { x: o.x + margin } : {}),
    ...(o.y !== undefined ? { y: o.y + margin } : {}),
    ...(o.x1 !== undefined ? { x1: o.x1 + margin, y1: (o.y1 ?? 0) + margin, x2: (o.x2 ?? 0) + margin, y2: (o.y2 ?? 0) + margin } : {}),
  });
  const notes = [
    r.observations,
    r.scaleBasis && `Maßstab: ${r.scaleBasis}`,
    r.uncertainties.length ? `Unsicher: ${r.uncertainties.join("; ")}` : "",
    r.sizeEstimated ? "Raummaße sind geschätzt – bitte vor Ort nachmessen." : "",
  ]
    .filter(Boolean)
    .join("\n");
  if (mode === "replace")
    return {
      ...plan,
      width: Math.max(plan.width, r.width + 2 * margin),
      depth: Math.max(plan.depth, r.depth + 2 * margin),
      walls: r.walls.map(shift),
      rooms: r.rooms.map(shift),
      objects: r.objects.map(shift),
      aiNotes: notes,
    };
  return {
    ...plan,
    walls: [...plan.walls, ...r.walls.map(shift)],
    rooms: [...plan.rooms, ...r.rooms.map(shift)],
    objects: [...plan.objects, ...r.objects.map(shift)],
    aiNotes: [plan.aiNotes, notes].filter(Boolean).join("\n\n"),
  };
}
