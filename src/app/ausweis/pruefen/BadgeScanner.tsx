"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CameraScanner } from "@/components/CameraScanner";
import { badgeCheckPath, badgeTokenFromScan } from "@/lib/badge";

export function BadgeScanner() {
  const router = useRouter();
  const [error, setError] = useState("");

  function handle(text: string) {
    const token = badgeTokenFromScan(text);
    if (!token) {
      setError("Das ist kein Ausweis-Code des AK Technik Centers.");
      return;
    }
    setError("");
    router.push(badgeCheckPath(token));
  }

  return (
    <>
      <CameraScanner onText={handle} />
      {error && <p role="alert" className="notice notice--error">{error}</p>}
    </>
  );
}
