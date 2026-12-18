// Benachrichtigungen: In-App (immer lokal gespeichert), Browser/System (Windows, iPad-PWA),
// E-Mail (als vorbereiteter E-Mail-Entwurf, da es keinen Server gibt).
import { db, nowIso, uid } from "./db";
import { loadSettings } from "./settings";
import { toast } from "./toast";
import type { AppNotification, NotificationType } from "./types";

export function browserNotificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export async function requestBrowserPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!browserNotificationsSupported()) return "unsupported";
  return Notification.requestPermission();
}

export function mailtoLink(to: string, n: Pick<AppNotification, "title" | "body">): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent("[AK Technik Plan] " + n.title)}&body=${encodeURIComponent(n.body)}`;
}

export async function notify(type: NotificationType, title: string, body = "", link?: string): Promise<void> {
  const settings = await loadSettings();
  const prefs = settings.notifications[type];
  const n: AppNotification = { id: uid(), at: nowIso(), type, title, body, link, read: false };
  if (prefs.inApp) {
    await db.notifications.add(n);
    toast(title, type === "error" ? "error" : "info");
  }
  if (prefs.browser && browserNotificationsSupported() && Notification.permission === "granted") {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const opts: NotificationOptions = { body, icon: "./icon.svg", tag: n.id, data: { link: link ? "./#" + link : "./" } };
      if (reg) await reg.showNotification(title, opts);
      else new Notification(title, opts);
    } catch {
      /* Systembenachrichtigung nicht möglich – In-App bleibt */
    }
  }
  if (prefs.email && settings.email) {
    // Ohne Server kann die App keine E-Mails versenden. Die Benachrichtigung wird markiert,
    // damit sie in der Benachrichtigungszentrale mit einem Klick als E-Mail-Entwurf geöffnet werden kann.
    await db.kv.put({ key: "emailPending", value: true });
  }
}
