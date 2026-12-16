import type { Profile } from "@/lib/types";

/** Schüler/innen (oder noch ohne Angabe) brauchen eine Klassenstufe; Lehrer/innen nicht. */
export function needsClass(profile: Pick<Profile, "person_type" | "class_level">): boolean {
  return profile.person_type !== "lehrer" && profile.class_level == null;
}
