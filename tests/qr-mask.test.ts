// @vitest-environment node
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import { readableMask } from "@/lib/qr-mask";

/** Echtes Rasterbild wie in der App (krumme Pixel je Kästchen durch feste Breite), dann mit ZXing lesen. */
function decodeRendered(text: string, maskPattern?: QRCode.QRCodeMaskPattern): string | null {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M", maskPattern });
  const n = qr.modules.size, margin = 4, w = 280;
  const cell = w / (n + 2 * margin);
  const lum = new Uint8ClampedArray(w * w);
  for (let py = 0; py < w; py++) {
    for (let px = 0; px < w; px++) {
      const x = Math.floor(px / cell) - margin, y = Math.floor(py / cell) - margin;
      lum[py * w + px] = x >= 0 && y >= 0 && x < n && y < n && qr.modules.get(y, x) ? 21 : 255;
    }
  }
  try {
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, w, w)))).getText();
  } catch {
    return null;
  }
}

describe("Lesbare QR-Codes", () => {
  it("jeder Ausweis-Code ist mit dem gewählten Maskenmuster für unseren Scanner lesbar", () => {
    let fixedNeeded = 0;
    for (let i = 0; i < 120; i++) {
      const url = `https://ak-technik.example.de/ausweis/pruefen/${randomBytes(16).toString("hex")}`;
      const mask = readableMask(url);
      if (mask !== undefined) fixedNeeded++;
      expect(decodeRendered(url, mask)).toBe(url);
    }
    // Ohne Auswahl wären einige unlesbar – die Funktion muss also tatsächlich eingreifen
    expect(fixedNeeded).toBeGreaterThan(0);
  });
});
