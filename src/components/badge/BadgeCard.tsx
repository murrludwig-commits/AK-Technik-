import { textOn } from "@/lib/badge";
import type { BadgeDesign } from "@/lib/badge-design";
import { LiveSeal } from "./LiveSeal";

export interface BadgeCardProps {
  design: Pick<BadgeDesign, "title" | "subtitle" | "logoUrl">;
  color: string;
  kindLabel: string;
  name: string;
  subline?: string | null;
  photoUrl?: string | null;
  initials: string;
  numbers: { label: string; value: string }[];
  facts: { label: string; value: string }[];
  /** Bildschirm: Schimmer + laufende Uhr (Screenshot-Schutz). Druck: Scheckkartenformat, kein Schimmer. */
  variant?: "screen" | "print";
  qr?: React.ReactNode;
  status?: { label: string; tone: string } | null;
}

/** Ausweiskarte – eine Darstellung für App, Besucher-Link und Druck. */
export function BadgeCard({ design, color, kindLabel, name, subline, photoUrl, initials, numbers, facts, variant = "screen", qr, status }: BadgeCardProps) {
  const on = textOn(color);
  return (
    <article className={`badge-card badge-card--${variant}`} aria-label={`Ausweis von ${name}`} style={{ ["--badge-color" as string]: color, ["--badge-on" as string]: on }}>
      {variant === "screen" && <span className="badge-card__shine" aria-hidden="true" />}
      <div className="badge-card__band">
        <span className="badge-card__brand">
          {design.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- öffentliches Logo aus dem Speicher
            <img src={design.logoUrl} alt="" className="badge-card__logo" crossOrigin="anonymous" />
          )}
          <span>
            <span className="badge-card__title">{design.title}</span>
            {design.subtitle && <span className="badge-card__subtitle">{design.subtitle}</span>}
          </span>
        </span>
        <span className="badge-card__kind">{kindLabel}</span>
      </div>
      <div className="badge-card__body">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signierte, kurzlebige Storage-URL
          <img src={photoUrl} alt={`Foto von ${name}`} className="badge-card__photo" crossOrigin="anonymous" draggable={false} />
        ) : (
          <div className="badge-card__photo badge-card__photo--empty" aria-hidden="true">{initials}</div>
        )}
        <div className="badge-card__who">
          <span className="badge-card__name">{name}</span>
          {subline && <span className="badge-card__sub">{subline}</span>}
          {numbers.map((n) => <span key={n.label} className="badge-card__num">{n.label} {n.value}</span>)}
          {status && <span className={`chip chip--${status.tone}`} style={{ alignSelf: "flex-start" }}>{status.label}</span>}
        </div>
        {qr && <div className="badge-card__qr">{qr}</div>}
      </div>
      <dl className="badge-card__facts" style={{ gridTemplateColumns: `repeat(${Math.max(facts.length, 1)}, minmax(0, 1fr))` }}>
        {facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
      </dl>
      {variant === "screen" && <div className="badge-card__live"><LiveSeal /></div>}
    </article>
  );
}
