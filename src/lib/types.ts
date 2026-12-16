export type MemberStatus = "pending" | "active" | "blocked" | "alumni";

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  is_system: boolean;
  sort: number;
}

export interface Permission {
  key: string;
  label: string;
  category: string;
  description: string;
  phase: number;
  sort: number;
}

export interface Profile {
  id: string;
  email: string | null;
  first_name: string;
  last_name: string;
  role_id: string | null;
  status: MemberStatus;
  class_level: number | null;
  class_label: string | null;
  graduation_year: number | null;
  membership_extended_until: string | null;
  entry_date: string;
  exit_date: string | null;
  member_number: string;
  phone: string | null;
  phone_visible: boolean;
  area: string | null;
  is_owner: boolean;
  hidden_from_member_list: boolean;
  person_type: "schueler" | "lehrer" | null;
  avatar_path?: string | null;
  created_at: string;
}

export const STATUS_LABEL: Record<MemberStatus, string> = {
  pending: "Wartet auf Freigabe",
  active: "Aktiv",
  blocked: "Gesperrt",
  alumni: "Ehemalig",
};

export function fullName(p: Pick<Profile, "first_name" | "last_name" | "email">): string {
  const name = `${p.first_name} ${p.last_name}`.trim();
  return name || p.email || "Unbenannt";
}
