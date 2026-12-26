import { Redirect, Stack, usePathname } from "expo-router";
import type { ReactNode } from "react";

import { useAuth } from "@/lib/auth";
import { MeProvider, useMe } from "@/lib/me";
import { colors } from "@/lib/theme";

/** Everything here needs a signed-in user. */
export default function AppLayout() {
  const { session } = useAuth();
  if (!session) return <Redirect href="/sign-in" />;
  return (
    <MeProvider>
      <OnboardingGate>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }} />
      </OnboardingGate>
    </MeProvider>
  );
}

/** New seekers first tell us their name and choose their RM. */
function OnboardingGate({ children }: { children: ReactNode }) {
  const { reg } = useMe();
  const path = usePathname();
  if (reg?.needs_onboarding && path !== "/welcome") return <Redirect href="/welcome" />;
  return <>{children}</>;
}
