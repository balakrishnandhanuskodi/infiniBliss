import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { friendlyError } from "@/lib/circles";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type AddResult = { result: "created" | "exists_mine" | "exists_other" | "invalid_mobile"; person_id?: string };

export default function NewContact() {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [reviewSent, setReviewSent] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/contacts"));

  async function add() {
    setSaving(true);
    setError(null);
    setTaken(false);
    const { data, error } = await supabase.rpc("rm_add_contact", {
      p_mobile: mobile,
      p_full_name: name.trim(),
      p_email: email.trim() || null,
      p_city: city.trim() || null,
    });
    setSaving(false);
    if (error) return setError(friendlyError(error.message));
    const r = data as AddResult;
    switch (r.result) {
      case "created":
        return router.replace({ pathname: "/contacts/[id]", params: { id: r.person_id!, invite: "1" } });
      case "exists_mine":
        return router.replace({ pathname: "/contacts/[id]", params: { id: r.person_id! } });
      case "exists_other":
        return setTaken(true);
      default:
        return setError("Please enter a valid mobile number. Add +country code for numbers outside India.");
    }
  }

  async function askAdmin() {
    setSaving(true);
    const { error } = await supabase.rpc("rm_request_review", { p_mobile: mobile, p_note: name.trim() || null });
    setSaving(false);
    if (error) setError(friendlyError(error.message));
    else setReviewSent(true);
  }

  return (
    <Screen>
      <TopBar title="Add contact" onBack={back} />
      <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={s.group}>
          <Text style={s.label}>Full name *</Text>
          <Field value={name} onChangeText={setName} placeholder="Name" maxLength={120} />
        </View>
        <View style={s.group}>
          <Text style={s.label}>Mobile number *</Text>
          <Field
            value={mobile}
            onChangeText={(t) => {
              setMobile(t);
              setTaken(false);
              setReviewSent(false);
            }}
            placeholder="98765 43210 or +1 415 555 0100"
            keyboardType="phone-pad"
            autoComplete="tel"
          />
          <Text style={s.hint}>Indian numbers can be typed without +91.</Text>
        </View>
        <View style={s.group}>
          <Text style={s.label}>Email</Text>
          <Field value={email} onChangeText={setEmail} placeholder="Optional" keyboardType="email-address" autoCapitalize="none" />
        </View>
        <View style={s.group}>
          <Text style={s.label}>City</Text>
          <Field value={city} onChangeText={setCity} placeholder="Optional" maxLength={80} />
        </View>

        {taken ? (
          <View style={s.notice}>
            <Text style={s.noticeTitle}>This mobile number is already registered with another Relationship Manager.</Text>
            <Text style={s.noticeText}>
              {reviewSent
                ? "Thanks. An Admin will review it and get back to you."
                : "If you believe this seeker should be with you, ask an Admin to review."}
            </Text>
            {reviewSent ? null : <Button label="Ask Admin to review" variant="ghost" onPress={askAdmin} loading={saving} />}
          </View>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
      <Button label="Add contact" onPress={add} loading={saving && !taken} disabled={!name.trim() || !mobile.trim()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  group: { gap: 6 },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  hint: { color: colors.muted, fontSize: 12 },
  notice: { backgroundColor: "#FFF4E5", borderRadius: 14, padding: 14, gap: 8 },
  noticeTitle: { color: colors.ink, fontWeight: "700", fontSize: 15 },
  noticeText: { color: colors.muted, fontSize: 14 },
});
