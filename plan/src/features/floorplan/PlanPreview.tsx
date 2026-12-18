// Kleine, nicht interaktive 2D-Vorschau eines Grundrisses (auch für den Export verwendet).
import type { FloorPlan } from "../../lib/types";
import { fmtLen } from "../../lib/floorplan";

export function PlanPreview({ plan, labels = false, exportMode = false }: { plan: FloorPlan; labels?: boolean; exportMode?: boolean }) {
  const visible = new Set(plan.layers.filter((l) => l.visible).map((l) => l.id));
  const fs = Math.max(plan.width, plan.depth) / 70;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${plan.width} ${plan.depth}`}
      width={exportMode ? plan.width : "100%"}
      height={exportMode ? plan.depth : "100%"}
      preserveAspectRatio="xMidYMid meet"
    >
      <rect width={plan.width} height={plan.depth} fill="#ffffff" />
      {plan.rooms.filter((r) => visible.has(r.layerId)).map((r) => (
        <g key={r.id}>
          <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={r.color} fillOpacity={0.35} />
          {labels && (
            <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" fontSize={fs * 1.2} fill="#1e293b" fontFamily="sans-serif">
              {r.name}
            </text>
          )}
        </g>
      ))}
      {plan.walls.filter((w) => visible.has(w.layerId)).map((w) => (
        <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="#334155" strokeWidth={w.thickness} strokeLinecap="square" />
      ))}
      {plan.objects.filter((o) => visible.has(o.layerId)).map((o) => (
        <g key={o.id} transform={`translate(${o.x} ${o.y}) rotate(${o.rotation})`}>
          {o.shape === "roundtable" || o.shape === "cylinder" || o.shape === "plant" ? (
            <ellipse rx={o.w / 2} ry={o.d / 2} fill={o.color} stroke="#0f172a" strokeWidth={1.5} strokeDasharray={o.estimated ? "6 4" : undefined} />
          ) : (
            <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} fill={o.color} stroke="#0f172a" strokeWidth={1.5} strokeDasharray={o.estimated ? "6 4" : undefined} />
          )}
          {labels && o.w > fs * 3 && (
            <text y={fs * 0.35} textAnchor="middle" fontSize={fs * 0.8} fill="#ffffff" stroke="#0f172a" strokeWidth={fs * 0.15} paintOrder="stroke" fontFamily="sans-serif">
              {o.name.length > 18 ? o.name.slice(0, 17) + "…" : o.name}
            </text>
          )}
        </g>
      ))}
      {labels && (
        <text x={plan.width - 10} y={plan.depth - 10} textAnchor="end" fontSize={fs} fill="#64748b" fontFamily="sans-serif">
          {fmtLen(plan.width, plan.unit)} × {fmtLen(plan.depth, plan.unit)}
        </text>
      )}
    </svg>
  );
}
