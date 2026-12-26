import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";

import { ErrorText, LinkButton, Screen, TopBar } from "@/components/ui";
import { friendlyError, timeLabel } from "@/lib/circles";
import { useMe } from "@/lib/me";
import { formatMobile } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type Review = { id: number; mobile: string; requested_by: string; note: string | null; created_at: string };
type Owner = { id: string; full_name: string; rm_name: string | null };

/** RMs asked an Admin to look at a number that belongs to another RM. */
export default function Reviews() {
  const { me } = useMe();
  const [rows, setRows] = useState<(Review & { by: string; owner: Owner | null })[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("ownership_reviews")
      .select("id, mobile, requested_by, note, created_at")
      .eq("status", "open")
      .order("created_at");
    if (error) return setError(friendlyError(error.message));
    const list = (data ?? []) as Review[];
    const [{ data: profs }, { data: owners }] = await Promise.all([
      supabase.from("profiles").select("account_id, display_name").in("account_id", [...new Set(list.map((r) => r.requested_by))]),
      supabase.from("people_overview").select("id, full_name, mobile, rm_name").in("mobile", list.map((r) => r.mobile)),
    ]);
    const byName = Object.fromEntries((profs ?? []).map((p) => [p.account_id, p.display_name || "RM"]));
    const byMobile = Object.fromEntries((owners ?? []).map((o) => [o.mobile, o as Owner]));
    setRows(list.map((r) => ({ ...r, by: byName[r.requested_by] ?? "RM", owner: byMobile[r.mobile] ?? null })));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function resolve(id: number) {
    const { error } = await supabase
      .from("ownership_reviews")
      .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: me?.id })
      .eq("id", id);
    if (error) setError(friendlyError(error.message));
    else load();
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/admin"));

  return (
    <Screen>
      <TopBar title="RM reviews" subtitle="Numbers an RM believes should be with them" onBack={back} />
      <ErrorText>{error}</ErrorText>
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ gap: 8 }}
        ListEmptyComponent={rows === null ? undefined : <Text style={s.muted}>Nothing to review.</Text>}
        renderItem={({ item }) => (
          <View style={s.card}>
            <Text style={s.title}>
              {item.by} asked about {formatMobile(item.mobile)}
            </Text>
            <Text style={s.muted}>
              {item.owner ? `${item.owner.full_name}, currently with ${item.owner.rm_name ?? "no RM"}` : "Number not found"}
              {item.note ? ` · Note: ${item.note}` : ""} · {timeLabel(item.created_at)}
            </Text>
            <View style={s.actions}>
              {item.owner ? (
                <LinkButton
                  label="Open person"
                  onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: item.owner!.id } })}
                />
              ) : null}
              <LinkButton label="Mark resolved" onPress={() => resolve(item.id)} />
            </View>
          </View>
        )}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, gap: 6, borderWidth: 1, borderColor: colors.line },
  title: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: "row", gap: 20, marginTop: 4 },
});
