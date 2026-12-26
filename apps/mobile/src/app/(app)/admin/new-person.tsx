import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, Chip, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { friendlyError } from "@/lib/circles";
import type { RmOption } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

/** Admin adds one person directly, optionally assigning an RM. Bulk loads use the launch import. */
export default function NewPerson() {
  const [form, setForm] = useState({ name: "", mobile: "", email: "", city: "" });
  const [rms, setRms] = useState<RmOption[]>([]);
  const [rm, setRm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("list_active_rms").then(({ data }) => setRms((data ?? []) as RmOption[]));
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("admin_add_person", {
      p_mobile: form.mobile,
      p_full_name: form.name.trim(),
      p_email: form.email.trim() || null,
      p_city: form.city.trim() || null,
      p_rm: rm,
    });
    setBusy(false);
    if (error) return setError(friendlyError(error.message));
    router.replace({ pathname: "/admin/person/[id]", params: { id: data as string } });
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/admin"));

  return (
    <Screen>
      <TopBar title="Add person" onBack={back} />
      <ScrollView contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
        <Field value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Full name *" maxLength={120} />
        <Field value={form.mobile} onChangeText={(v) => setForm({ ...form, mobile: v })} placeholder="Mobile * (Indian numbers without +91)" keyboardType="phone-pad" />
        <Field value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} placeholder="Email" autoCapitalize="none" keyboardType="email-address" />
        <Field value={form.city} onChangeText={(v) => setForm({ ...form, city: v })} placeholder="City" maxLength={80} />
        <Text style={s.label}>Relationship Manager (optional)</Text>
        <View style={s.wrap}>
          {rms.map((r) => (
            <Chip
              key={r.account_id}
              label={r.display_name}
              active={rm === r.account_id}
              onPress={() => setRm(rm === r.account_id ? null : r.account_id)}
            />
          ))}
        </View>
        <ErrorText>{error}</ErrorText>
      </ScrollView>
      <Button label="Add person" onPress={save} loading={busy} disabled={!form.name.trim() || !form.mobile.trim()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13, fontWeight: "600", marginTop: 6 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
