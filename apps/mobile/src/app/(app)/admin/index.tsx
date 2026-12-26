import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Avatar, Button, Chip, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { avatarColor, friendlyError } from "@/lib/circles";
import { PERSON_COLUMNS, STATUS_LABEL, formatMobile, type PersonRow } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

const FILTERS = ["All", "Needs RM", "Invited", "Registered"] as const;
type Filter = (typeof FILTERS)[number];

/** Admin home: everyone in infiniBliss, with the "needs an RM" queue. */
export default function AdminPeople() {
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [queue, setQueue] = useState(0);
  const [reviews, setReviews] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let q = supabase.from("people_overview").select(PERSON_COLUMNS).order("full_name").limit(300);
    if (filter === "Needs RM") q = q.eq("needs_rm", true);
    if (filter === "Invited") q = q.eq("status", "invited");
    if (filter === "Registered") q = q.eq("status", "registered");
    const text = query.trim().replace(/[,()%]/g, " ").trim();
    if (text) {
      const digits = text.replace(/\D/g, "");
      q = digits.length >= 3 ? q.like("mobile", `%${digits}%`) : q.or(`full_name.ilike.%${text}%,city.ilike.%${text}%`);
    }
    const [{ data, error }, nq, nr] = await Promise.all([
      q,
      supabase.from("people_overview").select("id", { count: "exact", head: true }).eq("needs_rm", true),
      supabase.from("ownership_reviews").select("id", { count: "exact", head: true }).eq("status", "open"),
    ]);
    if (error) return setError(friendlyError(error.message));
    setError(null);
    setRows((data ?? []) as PersonRow[]);
    setQueue(nq.count ?? 0);
    setReviews(nr.count ?? 0);
  }, [filter, query]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Search as you type (debounced).
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [query, load]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <Screen>
      <TopBar title="Admin" subtitle="People and Relationship Managers" onBack={back} />
      <View style={s.tiles}>
        <Tile label="Needs RM" value={queue} onPress={() => setFilter("Needs RM")} highlight={queue > 0} />
        <Tile label="RM reviews" value={reviews} onPress={() => router.push("/admin/reviews")} highlight={reviews > 0} />
        <Tile label="Programs" onPress={() => router.push("/admin/programs")} />
      </View>
      <Field value={query} onChangeText={setQuery} placeholder="Search name, mobile or city" autoCorrect={false} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        {FILTERS.map((f) => (
          <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </ScrollView>
      <ErrorText>{error}</ErrorText>
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.id}
        style={{ flex: 1 }}
        ItemSeparatorComponent={() => <View style={s.sep} />}
        ListEmptyComponent={rows === null ? undefined : <Text style={s.empty}>No one matches.</Text>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/admin/person/[id]", params: { id: item.id } })}
            style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
          >
            <Avatar name={item.full_name} color={avatarColor(item.id)} size={40} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={s.name} numberOfLines={1}>
                {item.full_name}
              </Text>
              <Text style={s.meta} numberOfLines={1}>
                {formatMobile(item.mobile)} · {STATUS_LABEL[item.status]}
              </Text>
            </View>
            <Text style={[s.rm, !item.rm_id && { color: colors.coral }]} numberOfLines={1}>
              {item.rm_id ? item.rm_name || "RM" : "No RM"}
            </Text>
          </Pressable>
        )}
      />
      <Button label="Add person" variant="ghost" onPress={() => router.push("/admin/new-person")} />
    </Screen>
  );
}

function Tile({ label, value, onPress, highlight }: { label: string; value?: number; onPress: () => void; highlight?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[s.tile, highlight && s.tileOn]}>
      <Text style={[s.tileValue, highlight && { color: colors.coral }]}>{value ?? "›"}</Text>
      <Text style={s.tileLabel}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, backgroundColor: colors.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.line, gap: 2 },
  tileOn: { borderColor: colors.coral },
  tileValue: { color: colors.ink, fontSize: 22, fontWeight: "700" },
  tileLabel: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  sep: { height: 1, backgroundColor: colors.line },
  name: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: 13 },
  rm: { color: colors.indigo, fontSize: 13, fontWeight: "600", maxWidth: 120 },
  empty: { color: colors.muted, textAlign: "center", paddingTop: 30 },
});
