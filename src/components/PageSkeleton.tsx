export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Wird geladen" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="skeleton" style={{ width: 220, height: 32 }} />
      <div className="card">
        <div className="skeleton" style={{ width: "70%" }} />
        <div className="skeleton" style={{ width: "45%" }} />
        <div className="skeleton" style={{ width: "60%" }} />
      </div>
    </div>
  );
}
