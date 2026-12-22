import { Redirect, Stack } from "expo-router";

import { useAuth } from "@/lib/auth";
import { MeProvider } from "@/lib/me";
import { colors } from "@/lib/theme";

/** Everything here needs a signed-in user. */
export default function AppLayout() {
  const { session } = useAuth();
  if (!session) return <Redirect href="/sign-in" />;
  return (
    <MeProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }} />
    </MeProvider>
  );
}
