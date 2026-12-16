"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CameraScanner } from "@/components/CameraScanner";
import { classifyScan } from "@/lib/scan";

export function BadgeScanner() {
  const router = useRouter();
  const [error, setError] = useState("");

  function handle(text: string) {
    const target = classifyScan(text, window.location.origin);
    if (!target || target.kind === "fremd") {
      setError("Dieser Code gehört nicht zum AK Technik Center.");
      return;
    }
    setError("");
    // Ausweise werden geprüft; Geräte und andere Codes der App öffnen ihre Seite.
    if (target.kind === "geraet") router.push(`/inventar/t/${encodeURIComponent(target.code)}`);
    else router.push(target.path);
  }

  return (
    <>
      <CameraScanner onText={handle} />
      {error && <p role="alert" className="notice notice--error">{error}</p>}
    </>
  );
}
