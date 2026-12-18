import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { Bell, CheckCheck, Mail, Trash2 } from "lucide-react";
import { db } from "../../lib/db";
import { relativeTime } from "../../lib/dates";
import { mailtoLink } from "../../lib/notify";
import { useSettings } from "../../lib/settings";
import { NOTIFICATION_LABEL } from "../../lib/types";
import { EmptyState, PageHeader, cx } from "../../components/ui";

export default function NotificationsPage() {
  const { settings } = useSettings();
  const list = useLiveQuery(() => db.notifications.orderBy("at").reverse().limit(300).toArray(), [], []);
  const markAll = () => db.notifications.toCollection().modify({ read: true });
  const clear = () => db.notifications.clear();

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Benachrichtigungen"
        subtitle="Erinnerungen, Fristen, Änderungen, KI-Hinweise, Backups und Warnungen"
        icon={<Bell size={22} />}
        actions={
          <>
            <button className="btn-secondary" onClick={markAll}>
              <CheckCheck size={16} /> Alle gelesen
            </button>
            <button className="btn-ghost" onClick={clear}>
              <Trash2 size={16} /> Leeren
            </button>
            <Link to="/einstellungen#benachrichtigungen" className="btn-ghost">
              Einstellungen
            </Link>
          </>
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={<Bell size={36} />} title="Keine Benachrichtigungen" text="Hier erscheinen Erinnerungen, Backup-Meldungen und Hinweise." />
      ) : (
        <div className="card divide-y divide-slate-100 dark:divide-white/5">
          {list.map((n) => (
            <div key={n.id} className={cx("flex items-start gap-3 px-4 py-3", !n.read && "bg-brand-50/50 dark:bg-brand-500/5")}>
              <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-brand-500")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{n.title}</span>
                  <span className="chip">{NOTIFICATION_LABEL[n.type]}</span>
                </div>
                {n.body && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{n.body}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span>{relativeTime(n.at)}</span>
                  {n.link && (
                    <Link to={n.link} className="font-medium text-brand-600 dark:text-brand-300" onClick={() => db.notifications.update(n.id, { read: true })}>
                      Öffnen
                    </Link>
                  )}
                  {settings.notifications[n.type].email && settings.email && (
                    <a href={mailtoLink(settings.email, n)} className="inline-flex items-center gap-1 font-medium text-brand-600 dark:text-brand-300">
                      <Mail size={12} /> Als E-Mail senden
                    </a>
                  )}
                  {!n.read && (
                    <button className="font-medium" onClick={() => db.notifications.update(n.id, { read: true })}>
                      Als gelesen markieren
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
