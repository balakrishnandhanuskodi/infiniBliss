import { router } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";

import { Button, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { friendlyError } from "@/lib/circles";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

export default function JoinCircle() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

  async function join() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("join_circle", { p_code: clean });
    setBusy(false);
    if (error || !data) return setError(friendlyError(error?.message) ?? "Could not join.");
    router.replace({ pathname: "/circle/[id]", params: { id: data as string } });
  }

  return (
    <Screen>
      <TopBar title="Join a circle" onBack={() => router.back()} />
      <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21 }}>
        Enter the 8-character code your RM or circle host shared with you.
      </Text>
      <Field
        value={code}
        onChangeText={setCode}
        placeholder="e.g. K7QM 2XPA"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={12}
        style={{ fontSize: 22, letterSpacing: 3, textAlign: "center" }}
        onSubmitEditing={() => clean.length === 8 && join()}
      />
      <ErrorText>{error}</ErrorText>
      <Button label="Join" onPress={join} loading={busy} disabled={clean.length !== 8} />
    </Screen>
  );
}
