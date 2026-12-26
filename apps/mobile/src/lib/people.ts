// Phase 1: people, RM contacts, programs (see docs/rm-community-spec.md).

export type PersonStatus = "invited" | "registered" | "inactive";

/** A row of the people_overview view (RLS: RMs see own contacts, Admin all). */
export type PersonRow = {
  id: string;
  full_name: string;
  mobile: string;
  email: string | null;
  city: string | null;
  status: PersonStatus;
  source: string;
  account_id: string | null;
  created_at: string;
  rm_id: string | null;
  assigned_at: string | null;
  rm_name: string | null;
  needs_rm: boolean;
};

export const PERSON_COLUMNS =
  "id, full_name, mobile, email, city, status, source, account_id, created_at, rm_id, assigned_at, rm_name, needs_rm";

export type Program = {
  id: string;
  name: string;
  category: string | null;
  start_date: string | null;
  end_date: string | null;
  year: number | null;
  location: string | null;
  mode: "online" | "offline" | "hybrid" | null;
  archived_at: string | null;
};

export type RmOption = { account_id: string; display_name: string; avatar_url: string | null };

export const STATUS_LABEL: Record<PersonStatus, string> = {
  invited: "Invited",
  registered: "Registered",
  inactive: "Inactive",
};

/** "919811111111" -> "+91 98111 11111"; other countries -> "+<digits>". */
export function formatMobile(m: string): string {
  const india = /^91(\d{5})(\d{5})$/.exec(m);
  return india ? `+91 ${india[1]} ${india[2]}` : `+${m}`;
}

/** Download link shown in invites; set EXPO_PUBLIC_APP_LINK once the app is in the stores. */
export const APP_LINK = process.env.EXPO_PUBLIC_APP_LINK ?? "";

export function inviteMessage(seekerName: string, rmName: string, mobile: string): string {
  const first = seekerName.trim().split(/\s+/)[0] || "there";
  const rm = rmName.trim() || "Your Relationship Manager";
  return [
    `Namaste ${first}!`,
    `${rm} has invited you to infiniBliss, the infinitheism community app.`,
    APP_LINK ? `1. Install the app: ${APP_LINK}` : "1. Install the infiniBliss app.",
    `2. Sign in with this mobile number: ${formatMobile(mobile)}. You'll get a one-time code by SMS.`,
    `3. You'll find ${rm.split(/\s+/)[0]} there, along with updates and your groups.`,
  ].join("\n");
}

export function programLabel(p: Pick<Program, "name" | "start_date" | "year" | "location">): string {
  const when = p.start_date
    ? new Date(p.start_date).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })
    : p.year
      ? String(p.year)
      : "";
  return [when, p.location].filter(Boolean).join(" · ");
}
