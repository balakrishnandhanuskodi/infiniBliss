import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { formatAccountNumber } from "@/lib/accountNumber";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL, useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

export default function Profile() {
  const { session } = useAuth();
  const { me, error: loadError, refresh } = useMe();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me) setName(me.display_name);
  }, [me]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  async function saveName() {
    if (!me) return;
    setSaving(true);
    setError(null);
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: name.trim(), updated_at: new Date().toISOString() })
      .eq("account_id", me.id);
    setSaving(false);
    if (error) setError(error.message);
    else await refresh();
  }

  if (!me) {
    return (
      <Screen>
        <TopBar title="Profile" onBack={back} />
        {loadError ? <ErrorText>{loadError}</ErrorText> : <ActivityIndicator color={colors.ink} />}
        {loadError ? <Button label="Sign out" variant="ghost" onPress={() => supabase.auth.signOut()} /> : null}
      </Screen>
    );
  }

  return (
    <Screen>
      <TopBar title="Profile" onBack={back} />

      <View style={s.card}>
        <Text style={s.label}>Account Number</Text>
        <Text style={s.acct} selectable>
          {formatAccountNumber(me.account_number)}
        </Text>
        <Text style={s.hint}>This number stays the same even if you change your mobile or email.</Text>
        <View style={s.pill}>
          <Text style={s.pillText}>{ROLE_LABEL[me.role]}</Text>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={s.label}>Display name</Text>
        <Field value={name} onChangeText={setName} placeholder="Your name" maxLength={80} />
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label="Save" onPress={saveName} loading={saving} disabled={name.trim() === me.display_name} />

      <Text style={s.phone}>
        Signed in as {session?.user.phone ? `+${session.user.phone}` : session?.user.email}
      </Text>
      <Button label="Sign out" variant="ghost" onPress={() => supabase.auth.signOut()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 20,
    padding: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.line,
  },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  acct: { color: colors.ink, fontSize: 26, fontWeight: "700", letterSpacing: 1 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  pill: {
    alignSelf: "flex-start",
    marginTop: 6,
    backgroundColor: colors.indigoSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: { color: colors.indigo, fontWeight: "700", fontSize: 12 },
  phone: { color: colors.muted, fontSize: 13, marginTop: "auto", textAlign: "center" },
});
