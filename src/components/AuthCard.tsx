import { Icon } from "./Icon";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <section className="card auth-card" aria-labelledby="auth-title">
        <div className="brand">
          <div className="brand__mark">
            <Icon name="bolt" size={22} strokeWidth={2.2} />
          </div>
          <div>
            <p style={{ margin: 0, fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 18 }}>AK Technik Center</p>
            {subtitle && (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <h1 id="auth-title" className="page-title" style={{ fontSize: 26 }}>
          {title}
        </h1>
        {children}
      </section>
    </div>
  );
}
