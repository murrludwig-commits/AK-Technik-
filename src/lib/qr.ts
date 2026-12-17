import "server-only";
import QRCode from "qrcode";
import { readableMask } from "./qr-mask";

/** QR-Code als SVG-Text (serverseitig erzeugt, keine externen Dienste). */
export async function qrSvg(text: string, size = 200, margin = 3): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin, width: size, errorCorrectionLevel: "M", maskPattern: readableMask(text, "M"), color: { dark: "#0b1530", light: "#ffffff" } });
}
