"use client";

export function PrintButton({ label = "Drucken / als PDF" }: { label?: string }) {
  return (
    <button type="button" className="btn no-print" onClick={() => window.print()}>
      {label}
    </button>
  );
}
