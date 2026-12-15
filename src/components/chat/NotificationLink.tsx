"use client";

import Link from "next/link";
import { markOneRead } from "@/app/benachrichtigungen/actions";

/** Link einer Benachrichtigung; markiert sie beim Anklicken als gelesen. */
export function NotificationLink({ id, href, unread, children }: { id: string; href: string; unread: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={`notif${unread ? " is-unread" : ""}`} onClick={() => { if (unread) void markOneRead(id); }}>
      {children}
    </Link>
  );
}
