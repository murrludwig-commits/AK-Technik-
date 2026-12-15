import QRCode from "qrcode";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";

export type QrLevel = "L" | "M" | "Q" | "H";

/** Darstellungen, in denen der Code lesbar sein muss: feste Breiten wie in der App (krumme Kästchengrößen) und sauber gerastert. */
const RENDERS: { width?: number; scale?: number; margin: number }[] = [
  { width: 280, margin: 4 },
  { width: 220, margin: 4 },
  { width: 132, margin: 3 },
  { scale: 4, margin: 4 },
];

function decodes(modules: { size: number; get(r: number, c: number): number | boolean }, text: string, r: (typeof RENDERS)[number]): boolean {
  const n = modules.size;
  const w = r.width ?? (n + 2 * r.margin) * (r.scale ?? 4);
  const cell = w / (n + 2 * r.margin);
  const lum = new Uint8ClampedArray(w * w);
  for (let py = 0; py < w; py++) {
    const y = Math.floor(py / cell) - r.margin;
    for (let px = 0; px < w; px++) {
      const x = Math.floor(px / cell) - r.margin;
      lum[py * w + px] = x >= 0 && y >= 0 && x < n && y < n && modules.get(y, x) ? 21 : 255;
    }
  }
  try {
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, w, w)))).getText() === text;
  } catch {
    return false;
  }
}

/** Prüft, ob unser eigener Scanner (ZXing) den Code in allen typischen Darstellungen lesen kann. */
function readable(text: string, level: QrLevel, maskPattern?: number): boolean {
  const qr = QRCode.create(text, { errorCorrectionLevel: level, ...(maskPattern === undefined ? {} : { maskPattern: maskPattern as QRCode.QRCodeMaskPattern }) });
  return RENDERS.every((r) => decodes(qr.modules, text, r));
}

/**
 * Maskenmuster für einen gut lesbaren Code. Etwa jeder zehnte QR-Code mit dem Standardmuster
 * ist für ZXing (unseren Scanner) nicht lesbar; ein anderes der 8 Muster behebt das.
 * Rückgabe undefined = Standard ist in Ordnung (oder keins half – dann Standard).
 */
export function readableMask(text: string, level: QrLevel = "M"): QRCode.QRCodeMaskPattern | undefined {
  if (readable(text, level)) return undefined;
  for (let m = 0; m < 8; m++) if (readable(text, level, m)) return m as QRCode.QRCodeMaskPattern;
  return undefined;
}
