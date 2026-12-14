import { getCurrentUser } from "@/lib/auth";
import { BottomNav } from "./BottomNav";

/** Navigation nur für angemeldete, aktive Benutzer. */
export async function AppNav() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (!user.isOwner && user.profile.status !== "active") return null;
  return <BottomNav permissions={[...user.permissions]} isOwner={user.isOwner} />;
}
