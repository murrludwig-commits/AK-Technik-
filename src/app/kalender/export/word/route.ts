import { NextResponse, type NextRequest } from "next/server";
import {
  AlignmentType, BorderStyle, Document, HeadingLevel, Packer, PageOrientation, Paragraph, ShadingType,
  Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import { can, getCurrentUser } from "@/lib/auth";
import { exportParams, loadMonthExport } from "@/lib/calendar-export";
import { createClient } from "@/lib/supabase/server";

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const border = { style: BorderStyle.SINGLE, size: 4, color: "9AA6BF" };

/** Monatskalender als Word-Datei (.docx, Querformat) zum Weiterbearbeiten. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || !can(user, "calendar.view")) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const { day, keys } = exportParams(sp.get("datum") ?? undefined, sp.get("kal") ?? undefined);
  const supabase = await createClient();
  const m = await loadMonthExport(supabase, day, keys);

  const header = new TableRow({
    tableHeader: true,
    children: WEEKDAYS.map((w) => new TableCell({
      shading: { type: ShadingType.CLEAR, fill: "0B1530", color: "auto" },
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: w, bold: true, color: "FFFFFF", size: 18 })] })],
    })),
  });
  const rows = m.weeks.map((week) => new TableRow({
    height: { value: 1500, rule: "atLeast" },
    children: week.map((d) => new TableCell({
      verticalAlign: VerticalAlign.TOP,
      shading: d.inMonth ? undefined : { type: ShadingType.CLEAR, fill: "EEF1F6", color: "auto" },
      borders: { top: border, bottom: border, left: border, right: border },
      children: [
        new Paragraph({ children: [new TextRun({ text: String(Number(d.day.slice(8))), bold: true, size: 20, color: d.inMonth ? "0B1530" : "9AA6BF" })] }),
        ...d.events.map((e) => new Paragraph({
          spacing: { before: 40 },
          children: [
            new TextRun({ text: "■ ", color: e.color.replace("#", ""), size: 14 }),
            new TextRun({ text: `${e.time ? `${e.time} ` : ""}${e.title}${e.cancelled ? " (abgesagt)" : ""}`, size: 16, strike: e.cancelled }),
          ],
        })),
      ],
    })),
  }));

  const doc = new Document({
    creator: "AK Technik Center",
    title: `Kalender ${m.title}`,
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 700, bottom: 700, left: 700, right: 700 } } },
      children: [
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: `AK Technik – ${m.title}`, bold: true })] }),
        new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: m.calendars.map((c) => c.name).join(" · "), size: 18, color: "5B6B8A" })] }),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [header, ...rows] }),
      ],
    }],
  });
  const buffer = await Packer.toBuffer(doc);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="ak-technik-kalender-${m.month}.docx"`,
      "Cache-Control": "no-store",
    },
  });
}
