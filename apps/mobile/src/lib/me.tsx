import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { useAuth } from "./auth";
import { supabase } from "./supabase";

export type Role = "seeker" | "rm" | "moderator" | "admin";

export const ROLE_LABEL: Record<Role, string> = {
  seeker: "Seeker",
  rm: "Relationship Manager",
  moderator: "Moderator",
  admin: "Admin",
};

export type Me = { id: string; account_number: string; role: Role; display_name: string };

/** From my_registration_state(): where the signed-in person stands with their RM. */
export type Registration = {
  needs_onboarding: boolean;
  person_id: string | null;
  rm_id: string | null;
  rm_name: string | null;
  rm_avatar: string | null;
  awaiting_rm: boolean;
};

type MeState = { me: Me | null; reg: Registration | null; error: string | null; refresh: () => Promise<void> };

const MeContext = createContext<MeState>({ me: null, reg: null, error: null, refresh: async () => {} });

/** The signed-in person's account + profile, loaded once for all app screens. */
export function MeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [me, setMe] = useState<Me | null>(null);
  const [reg, setReg] = useState<Registration | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const [{ data: acct, error: e1 }, { data: prof, error: e2 }, { data: state }] = await Promise.all([
      supabase.from("accounts").select("account_number, role").eq("id", userId).single(),
      supabase.from("profiles").select("display_name").eq("account_id", userId).single(),
      supabase.rpc("my_registration_state"),
    ]);
    // Older databases without Phase 1 simply have no registration state.
    setReg((state as Registration | null) ?? null);
    if (e1 || e2 || !acct) {
      setError((e1 ?? e2)?.message ?? "Could not load your account.");
      return;
    }
    setError(null);
    setMe({ id: userId, ...acct, display_name: prof?.display_name ?? "" });
  }, [userId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return <MeContext.Provider value={{ me, reg, error, refresh }}>{children}</MeContext.Provider>;
}

export const useMe = () => useContext(MeContext);

export const isStaff = (r?: Role) => r === "rm" || r === "moderator" || r === "admin";
export const isModOrAdmin = (r?: Role) => r === "moderator" || r === "admin";
