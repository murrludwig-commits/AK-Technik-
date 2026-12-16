import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, can } from "@/lib/auth";
import { csvRow } from "@/lib/inventory";
import { priorityLabel } from "@/lib/orders";
import { createClient } from "@/lib/supabase/server";
import { getSystemState } from "@/lib/system-state";
import { TASK_DONE, taskStatusText } from "@/lib/tasks";

const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

/** Aufgaben-Export als CSV (Semikolon, UTF-8 mit BOM → öffnet direkt in Excel). Nur sichtbare Aufgaben (RLS). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (!user.isOwner && user.profile.status !== "active") || (!can(user, "tasks.view") && !can(user, "tasks.manage"))) {
    return new NextResponse("Keine Berechtigung", { status: 403 });
  }
  const filter = request.nextUrl.searchParams.get("filter") ?? "alle";
  await getSystemState(); // eigene Statusnamen laden
  const supabase = await createClient();
  let query = supabase.from("tasks")
    .select("task_number, title, status, custom_status_id, priority, due_at, progress, completed_at, task_types(name), teams(name), orders(order_number), responsible_id, task_assignees(user_id), task_time(minutes)")
    .order("task_number").limit(5000);
  if (filter === "erledigt") query = query.in("status", [...TASK_DONE]);
  else if (filter !== "alle_inkl") query = query.not("status", "in", `(${TASK_DONE.join(",")})`);
  const [{ data: tasks, error }, { data: members }] = await Promise.all([query, supabase.rpc("active_members")]);
  if (error) return new NextResponse("Export fehlgeschlagen", { status: 500 });
  const names = new Map(((members ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]));

  const lines = [csvRow(["Nr.", "Titel", "Typ", "Status", "Priorität", "Frist", "Fortschritt (%)", "Verantwortlich", "Zugewiesen", "Team", "Auftrag", "Zeit (Min.)", "Erledigt am"])];
  for (const t of tasks ?? []) {
    lines.push(csvRow([
      t.task_number, t.title, (t.task_types as unknown as { name: string } | null)?.name ?? "", taskStatusText(t.status, t.custom_status_id), priorityLabel(t.priority),
      t.due_at ? dt.format(new Date(t.due_at)) : "", t.progress,
      t.responsible_id ? names.get(t.responsible_id) ?? "" : "",
      (t.task_assignees ?? []).map((a: { user_id: string }) => names.get(a.user_id) ?? "Mitglied").join(", "),
      (t.teams as unknown as { name: string } | null)?.name ?? "", (t.orders as unknown as { order_number: string } | null)?.order_number ?? "",
      (t.task_time ?? []).reduce((s: number, r: { minutes: number }) => s + r.minutes, 0),
      t.completed_at ? dt.format(new Date(t.completed_at)) : "",
    ]));
  }
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aufgaben-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
