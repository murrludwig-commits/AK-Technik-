import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoAccess } from "@/components/NoAccess";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ActionForm } from "@/components/form/ActionForm";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createBackup, restoreTable, saveKeep } from "./actions";

export const metadata: Metadata = { title: "Backups" };

interface BackupList {
  backups: { id: string; zeit: string; pfad: string | null; bytes: number | null; tabellen: number | null; zeilen: number | null; manuell: boolean; geprueft: boolean; hinweis: string | null; fehler: string | null; von: string | null }[];
  tabellen: string[];
  aufbewahren: { auto: number; manuell: number };
  zeitplan: { plan: string; aktiv: boolean } | null;
}

/** Verständliche Namen der wiederherstellbaren Bereiche. */
const TABLE_LABEL: Record<string, string> = {
  items: "Inventar: Geräte", item_categories: "Inventar: Kategorien", locations: "Inventar: Lagerorte", loans: "Inventar: Ausleihen",
  reservations: "Inventar: Reservierungen", item_history: "Inventar: Geräteverlauf",
  orders: "Aufträge", order_types: "Auftragsarten", order_members: "Auftrags-Teams", order_checklist: "Auftrags-Checklisten",
  order_history: "Auftragsverlauf", events: "Kalender: Termine", event_attendees: "Kalender: Teilnehmende", calendars: "Kalender",
  tasks: "Aufgaben", task_types: "Aufgabenarten", task_assignees: "Aufgaben: Zuweisungen", task_checklist: "Aufgaben: Checklisten",
  task_comments: "Aufgaben: Kommentare", task_time: "Aufgaben: Zeiten", task_history: "Aufgabenverlauf",
  teams: "Teams", team_members: "Team-Mitglieder", templates: "Vorlagen", template_types: "Vorlagenarten", template_versions: "Vorlagen: Versionen",
  reminders: "Erinnerungen", conversations: "Chats", conversation_members: "Chat-Mitglieder", messages: "Chat-Nachrichten",
  notifications: "Benachrichtigungen", knowledge_docs: "Wissensablage", badge_cards: "Ausweiskarten", badge_scans: "Ausweis-Scans",
  folders: "Dateiordner", roles: "Rollen", role_permissions: "Rollenrechte", user_permission_overrides: "Individuelle Rechte",
  invitations: "Einladungen", privacy_consents: "Einwilligungen",
};
const label = (t: string) => TABLE_LABEL[t] ?? t;

const dtFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });
const kb = (b: number | null) => (b === null ? "–" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`);

export default function BackupsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Backups />
    </Suspense>
  );
}

async function Backups() {
  const user = await requireUser();
  if (!user.isOwner) return <NoAccess permission="Owner" />;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("backup_list");
  const b = data as BackupList | null;
  if (error || !b) return <p role="alert" className="notice notice--error">Die Backups konnten nicht geladen werden.</p>;
  const ok = b.backups.filter((x) => x.pfad && !x.fehler);
  const last = b.backups[0];

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}><Link href="/system">System</Link></p>
          <h1 className="page-title">Backups</h1>
        </div>
        <ActionForm action={createBackup} submitLabel="Jetzt sichern" pendingLabel="Sicherung läuft …" className="form form--inline" />
      </header>

      <section className="kpis" aria-label="Backup-Stand">
        <div className={`kpi${last && (last.fehler || !last.geprueft) ? " kpi--error" : ""}`}>
          <span className="kpi__label">Letzte Sicherung</span>
          <span className="kpi__value" style={{ fontSize: 20 }}>{last ? dtFmt.format(new Date(last.zeit)) : "noch keine"}</span>
        </div>
        <div className="kpi"><span className="kpi__label">Gespeicherte Sicherungen</span><span className="kpi__value">{ok.length}</span></div>
        <div className={`kpi${b.zeitplan?.aktiv ? "" : " kpi--error"}`}><span className="kpi__label">Automatisch</span><span className="kpi__value" style={{ fontSize: 20 }}>{b.zeitplan?.aktiv ? "jede Nacht" : "aus"}</span></div>
      </section>

      <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        Gesichert werden alle Daten der App (Geräte, Aufträge, Termine, Aufgaben, Chats, Vorlagen, Ausweise, Rechte …). Jede Sicherung wird danach
        automatisch neu gelesen und geprüft. Hochgeladene Dateien selbst (Fotos, PDFs) sind nicht enthalten, nur ihre Liste. Die Sicherungen liegen
        verschlüsselt im Supabase-Speicher in Frankfurt – also im selben Projekt wie die App. <strong>Lade deshalb regelmäßig (z. B. monatlich)
        eine Sicherung herunter</strong> und bewahre sie an einem zweiten Ort auf.
      </p>

      <section className="card" aria-labelledby="h-verlauf">
        <h2 id="h-verlauf" className="card__title">Verlauf</h2>
        {b.backups.length === 0 ? <p className="muted" style={{ margin: 0 }}>Noch keine Sicherung.</p> : (
          <ul className="list">
            {b.backups.map((x) => (
              <li key={x.id} className="list__row" style={{ alignItems: "center", gap: 10 }}>
                <span style={{ flex: 1 }}>
                  {dtFmt.format(new Date(x.zeit))} · {x.manuell ? `von Hand${x.von ? ` (${x.von})` : ""}` : "automatisch"}{" "}
                  {x.fehler ? <span className="chip chip--error">Fehler</span> : x.geprueft ? <span className="chip chip--ok">geprüft</span> : <span className="chip chip--warn">ungeprüft</span>}
                  <br /><span className="muted" style={{ fontSize: 12 }}>{x.fehler ?? `${kb(x.bytes)} · ${x.zeilen ?? 0} Einträge in ${x.tabellen ?? 0} Tabellen${x.hinweis ? ` · ${x.hinweis}` : ""}`}</span>
                </span>
                {x.pfad && !x.fehler && <a className="btn" href={`/system/backups/download?pfad=${encodeURIComponent(x.pfad)}`}>Herunterladen</a>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid">
        <section className="card" aria-labelledby="h-restore">
          <h2 id="h-restore" className="card__title">Gelöschte Einträge zurückholen</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
            Holt alle Einträge eines Bereichs zurück, die es in der Sicherung gab und die inzwischen gelöscht wurden. Vorhandene Einträge werden nicht
            verändert. Konten, Protokolle und Dateien lassen sich so nicht wiederherstellen.
          </p>
          {ok.length === 0 ? <p className="muted" style={{ margin: 0 }}>Erst nach der ersten Sicherung möglich.</p> : (
            <ActionForm action={restoreTable} submitLabel="Zurückholen" pendingLabel="Wird wiederhergestellt …" variant="secondary">
              <div className="field">
                <label htmlFor="r-path">Sicherung</label>
                <select id="r-path" name="path" required>
                  {ok.map((x) => <option key={x.id} value={x.pfad!}>{dtFmt.format(new Date(x.zeit))}{x.manuell ? " (von Hand)" : ""}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="r-table">Bereich</label>
                <select id="r-table" name="table" required>
                  {[...b.tabellen].sort((a, c) => label(a).localeCompare(label(c), "de")).map((t) => <option key={t} value={t}>{label(t)}</option>)}
                </select>
              </div>
              <label className="check"><input type="checkbox" name="confirm" required /> Gelöschte Einträge aus dieser Sicherung zurückholen</label>
            </ActionForm>
          )}
        </section>

        <section className="card" aria-labelledby="h-keep">
          <h2 id="h-keep" className="card__title">Aufbewahrung</h2>
          <ActionForm action={saveKeep} submitLabel="Speichern" variant="secondary">
            <div className="field">
              <label htmlFor="k-auto">Automatische Sicherungen behalten (Nächte)</label>
              <input id="k-auto" name="auto" type="number" min={3} max={60} defaultValue={b.aufbewahren.auto} required />
            </div>
            <div className="field">
              <label htmlFor="k-man">Sicherungen von Hand behalten</label>
              <input id="k-man" name="manual" type="number" min={1} max={30} defaultValue={b.aufbewahren.manuell} required />
            </div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
