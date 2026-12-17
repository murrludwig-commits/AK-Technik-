/** Druckformate für Geräte-Etiketten. */
export type LabelFormat = "dezent" | "nurqr" | "standard";

export const LABEL_FORMATS: Record<LabelFormat, { name: string; hint: string; perSheet: number | null }> = {
  dezent: {
    name: "Dezent (38 × 21 mm)",
    hint: "Kleiner QR-Code mit Inventarnummer, ohne Gerätename. Passt auf A4-Bögen mit 65 Etiketten (38 × 21,2 mm, z. B. Zweckform 3666). Mit transparenten oder matt-weißen Etiketten fällt der Aufkleber am Gerät kaum auf.",
    perSheet: 65,
  },
  nurqr: {
    name: "Nur QR (38 × 21 mm)",
    hint: "Nur der QR-Code, ganz ohne Text – am unauffälligsten. Gleicher Bogen wie „Dezent“ (65 Etiketten, 38 × 21,2 mm). Die Inventarnummer steht trotzdem in der App, sobald man scannt.",
    perSheet: 65,
  },
  standard: {
    name: "Groß mit Name",
    hint: "Großes Etikett mit Gerätename, Inventarnummer und „AK Technik“, z. B. für Kisten und Cases. Zum Ausschneiden.",
    perSheet: null,
  },
};

export function isLabelFormat(v: string): v is LabelFormat {
  return v in LABEL_FORMATS;
}
