// Einheitlicher SVG-Renderer für Editor und Export (SVG/PNG/JPG/PDF sehen identisch aus).
import QRCode from "qrcode";
import {
  Calendar,
  Camera,
  Car,
  Clock,
  Coffee,
  Gift,
  Globe,
  Guitar,
  Heart,
  Info,
  Lightbulb,
  Mail,
  MapPin,
  Mic,
  Music,
  Music2,
  PartyPopper,
  Phone,
  Projector,
  Radio,
  Smile,
  Sparkles,
  Speaker,
  Star,
  Sun,
  Theater,
  Ticket,
  Trophy,
  Tv,
  Users,
  Utensils,
  Video,
  Volume2,
  Wifi,
  Zap,
  Accessibility,
  type LucideIcon,
} from "lucide-react";
import type { Fill, Poster, PosterElement } from "../../lib/types";
import { PT_TO_MM } from "../../lib/poster";

export const ICONS: Record<string, LucideIcon> = {
  music: Music,
  "music-2": Music2,
  guitar: Guitar,
  mic: Mic,
  speaker: Speaker,
  volume: Volume2,
  radio: Radio,
  lightbulb: Lightbulb,
  projector: Projector,
  tv: Tv,
  video: Video,
  camera: Camera,
  theater: Theater,
  party: PartyPopper,
  sparkles: Sparkles,
  star: Star,
  heart: Heart,
  smile: Smile,
  trophy: Trophy,
  gift: Gift,
  ticket: Ticket,
  calendar: Calendar,
  clock: Clock,
  "map-pin": MapPin,
  globe: Globe,
  mail: Mail,
  phone: Phone,
  info: Info,
  users: Users,
  coffee: Coffee,
  food: Utensils,
  car: Car,
  wifi: Wifi,
  zap: Zap,
  sun: Sun,
  accessibility: Accessibility,
};

let measureCtx: CanvasRenderingContext2D | null = null;
function measure(text: string, font: string): number {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 5;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** Zeilenumbruch nach verfügbarer Breite (in mm). */
export function wrapText(text: string, widthMm: number, fontSizeMm: number, family: string, weight: number, italic: boolean): string[] {
  const scale = 10; // Messung in höherer Auflösung
  const font = `${italic ? "italic " : ""}${weight} ${fontSizeMm * scale}px ${family}`;
  const maxW = widthMm * scale;
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/);
    let line = "";
    for (const w of words) {
      const test = line + w;
      if (line && measure(test.trimEnd(), font) > maxW && w.trim()) {
        out.push(line.trimEnd());
        line = w.trimStart();
      } else line = test;
    }
    out.push(line.trimEnd());
  }
  return out;
}

function fillId(el: { id: string }, suffix = "f") {
  return `g-${el.id}-${suffix}`;
}

function FillDef({ id, fill }: { id: string; fill?: Fill }) {
  if (!fill || fill.type === "solid") return null;
  if (fill.type === "radial")
    return (
      <radialGradient id={id} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor={fill.color} />
        <stop offset="100%" stopColor={fill.color2 ?? fill.color} />
      </radialGradient>
    );
  const a = ((fill.angle ?? 90) - 90) * (Math.PI / 180);
  const x = Math.cos(a) / 2;
  const y = Math.sin(a) / 2;
  return (
    <linearGradient id={id} x1={`${50 - x * 100}%`} y1={`${50 - y * 100}%`} x2={`${50 + x * 100}%`} y2={`${50 + y * 100}%`}>
      <stop offset="0%" stopColor={fill.color} />
      <stop offset="100%" stopColor={fill.color2 ?? fill.color} />
    </linearGradient>
  );
}

function paint(el: { id: string }, fill?: Fill, suffix = "f") {
  if (!fill) return "none";
  return fill.type === "solid" ? fill.color : `url(#${fillId(el, suffix)})`;
}

function starPoints(w: number, h: number, n = 5): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.21;
    const a = (Math.PI / n) * i - Math.PI / 2;
    pts.push(`${w / 2 + Math.cos(a) * r * w},${h / 2 + Math.sin(a) * r * h}`);
  }
  return pts.join(" ");
}

function qrPath(value: string): { size: number; d: string } {
  try {
    const q = QRCode.create(value || " ", { errorCorrectionLevel: "M" });
    const n = q.modules.size;
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return { size: n, d };
  } catch {
    return { size: 1, d: "" };
  }
}

function TextBlock({ el, x = 0, y = 0, w, text, fontSizePt, color, weight, family, align, lineHeight = 1.15, italic }: {
  el: PosterElement;
  x?: number;
  y?: number;
  w: number;
  text: string;
  fontSizePt: number;
  color: string;
  weight: number;
  family: string;
  align: "left" | "center" | "right";
  lineHeight?: number;
  italic?: boolean;
}) {
  const fs = fontSizePt * PT_TO_MM;
  const lines = wrapText(text, w, fs, family, weight, !!italic);
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  const tx = align === "center" ? x + w / 2 : align === "right" ? x + w : x;
  return (
    <text
      key={el.id + "t"}
      x={tx}
      y={y}
      fill={color}
      fontFamily={family}
      fontSize={fs}
      fontWeight={weight}
      fontStyle={italic ? "italic" : undefined}
      textAnchor={anchor}
      style={{ whiteSpace: "pre" }}
    >
      {lines.map((l, i) => (
        <tspan key={i} x={tx} dy={i === 0 ? fs * 0.9 : fs * lineHeight}>
          {l || " "}
        </tspan>
      ))}
    </text>
  );
}

export function ElementView({ el }: { el: PosterElement }) {
  const { w, h } = el;
  const transform = `translate(${el.x} ${el.y}) rotate(${el.rotation} ${w / 2} ${h / 2})`;
  let body: React.ReactNode = null;

  switch (el.type) {
    case "text":
      body = (
        <TextBlock
          el={el}
          w={w}
          text={el.text ?? ""}
          fontSizePt={el.fontSize ?? 24}
          color={el.color ?? "#000"}
          weight={el.fontWeight ?? 400}
          family={el.fontFamily ?? "sans-serif"}
          align={el.align ?? "left"}
          lineHeight={el.lineHeight}
          italic={el.italic}
        />
      );
      break;
    case "image":
      body = el.src ? (
        <>
          <clipPath id={fillId(el, "clip")}>
            <rect width={w} height={h} rx={el.radius ?? 0} />
          </clipPath>
          <image href={el.src} width={w} height={h} preserveAspectRatio={el.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice"} clipPath={`url(#${fillId(el, "clip")})`} />
          {(el.strokeWidth ?? 0) > 0 && <rect width={w} height={h} rx={el.radius ?? 0} fill="none" stroke={el.stroke} strokeWidth={el.strokeWidth} />}
        </>
      ) : (
        <rect width={w} height={h} fill="#e2e8f0" stroke="#94a3b8" strokeDasharray="2 2" strokeWidth={0.4} />
      );
      break;
    case "shape": {
      const fill = paint(el, el.fill);
      const stroke = (el.strokeWidth ?? 0) > 0 ? el.stroke : "none";
      const sw = el.strokeWidth ?? 0;
      const sh = el.shape ?? "rect";
      body = (
        <>
          <defs>
            <FillDef id={fillId(el)} fill={el.fill} />
          </defs>
          {sh === "rect" && <rect width={w} height={h} rx={el.radius ?? 0} fill={fill} stroke={stroke} strokeWidth={sw} />}
          {sh === "ellipse" && <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={fill} stroke={stroke} strokeWidth={sw} />}
          {sh === "triangle" && <polygon points={`${w / 2},0 ${w},${h} 0,${h}`} fill={fill} stroke={stroke} strokeWidth={sw} />}
          {sh === "diamond" && <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} fill={fill} stroke={stroke} strokeWidth={sw} />}
          {sh === "star" && <polygon points={starPoints(w, h)} fill={fill} stroke={stroke} strokeWidth={sw} />}
          {sh === "line" && <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke={el.fill?.color ?? "#000"} strokeWidth={Math.max(0.3, sw || h * 0.2)} strokeLinecap="round" />}
        </>
      );
      break;
    }
    case "icon": {
      const Icon = ICONS[el.icon ?? "star"] ?? Star;
      body = <Icon width={w} height={h} color={el.color ?? "#000"} strokeWidth={el.strokeWidth ?? 2} absoluteStrokeWidth={false} />;
      break;
    }
    case "qr": {
      const q = qrPath(el.qrValue ?? "");
      const quiet = 2;
      const total = q.size + quiet * 2;
      body = (
        <svg width={w} height={h} viewBox={`${-quiet} ${-quiet} ${total} ${total}`} shapeRendering="crispEdges">
          <rect x={-quiet} y={-quiet} width={total} height={total} fill={el.fill?.color ?? "#fff"} />
          <path d={q.d} fill={el.color ?? "#000"} />
        </svg>
      );
      break;
    }
    case "table": {
      const rows = el.rows?.length ? el.rows : [[""]];
      const cols = Math.max(...rows.map((r) => r.length));
      const rh = h / rows.length;
      const cw = w / cols;
      const fs = (el.fontSize ?? 12) * PT_TO_MM;
      body = (
        <>
          <rect width={w} height={h} fill="#ffffff" />
          {el.headerFill && <rect width={w} height={rh} fill={el.headerFill} />}
          {rows.map((r, ri) =>
            Array.from({ length: cols }, (_, ci) => (
              <text
                key={`${ri}-${ci}`}
                x={ci * cw + Math.min(2, cw * 0.05)}
                y={ri * rh + rh / 2 + fs * 0.35}
                fontSize={fs}
                fontFamily={el.fontFamily}
                fontWeight={ri === 0 ? 700 : 400}
                fill={ri === 0 && el.headerFill ? "#ffffff" : el.color ?? "#000"}
              >
                {r[ci] ?? ""}
              </text>
            )),
          )}
          {Array.from({ length: rows.length + 1 }, (_, i) => (
            <line key={"h" + i} x1={0} x2={w} y1={i * rh} y2={i * rh} stroke={el.stroke ?? "#cbd5e1"} strokeWidth={0.3} />
          ))}
          {Array.from({ length: cols + 1 }, (_, i) => (
            <line key={"v" + i} y1={0} y2={h} x1={i * cw} x2={i * cw} stroke={el.stroke ?? "#cbd5e1"} strokeWidth={0.3} />
          ))}
        </>
      );
      break;
    }
    case "info": {
      const Icon = el.icon ? ICONS[el.icon] : undefined;
      const pad = Math.min(w, h) * 0.18;
      const iconSize = h - pad * 2;
      const tx = Icon ? pad * 2 + iconSize : pad;
      const fs = (el.fontSize ?? 14) * PT_TO_MM;
      body = (
        <>
          <defs>
            <FillDef id={fillId(el)} fill={el.fill} />
          </defs>
          <rect width={w} height={h} rx={el.radius ?? 0} fill={paint(el, el.fill)} />
          {Icon && (
            <g transform={`translate(${pad} ${pad})`}>
              <Icon width={iconSize} height={iconSize} color={el.color ?? "#000"} strokeWidth={2} />
            </g>
          )}
          <text x={tx} y={h / 2 - fs * 0.25} fontSize={fs * 0.6} fontFamily={el.fontFamily} fill={el.color} opacity={0.7} fontWeight={600} letterSpacing={fs * 0.03}>
            {(el.label ?? "").toUpperCase()}
          </text>
          <text x={tx} y={h / 2 + fs * 0.85} fontSize={fs} fontFamily={el.fontFamily} fill={el.color} fontWeight={700}>
            {el.text}
          </text>
        </>
      );
      break;
    }
  }
  return (
    <g transform={transform} opacity={el.opacity} data-id={el.id}>
      {body}
    </g>
  );
}

export function PosterSVG({
  poster,
  bleed = 0,
  fontsCss = "",
  exportMode = false,
  children,
}: {
  poster: Poster;
  bleed?: number;
  fontsCss?: string;
  exportMode?: boolean;
  children?: React.ReactNode;
}) {
  const { width: W, height: H, background: bg } = poster;
  const bgFill: Fill = bg;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      xmlnsXlink="http://www.w3.org/1999/xlink"
      viewBox={`${-bleed} ${-bleed} ${W + 2 * bleed} ${H + 2 * bleed}`}
      width={exportMode ? `${W + 2 * bleed}mm` : "100%"}
      height={exportMode ? `${H + 2 * bleed}mm` : "100%"}
    >
      {fontsCss && <style>{fontsCss}</style>}
      <defs>
        <FillDef id="poster-bg" fill={bgFill} />
        <clipPath id="poster-clip">
          <rect x={-bleed} y={-bleed} width={W + 2 * bleed} height={H + 2 * bleed} />
        </clipPath>
      </defs>
      <g clipPath="url(#poster-clip)">
        <rect x={-bleed} y={-bleed} width={W + 2 * bleed} height={H + 2 * bleed} fill={bgFill.type === "solid" ? bgFill.color : "url(#poster-bg)"} />
        {bg.image && <image href={bg.image} x={-bleed} y={-bleed} width={W + 2 * bleed} height={H + 2 * bleed} preserveAspectRatio="xMidYMid slice" />}
        {poster.elements.filter((e) => !e.hidden).map((e) => (
          <ElementView key={e.id} el={e} />
        ))}
      </g>
      {children}
    </svg>
  );
}
