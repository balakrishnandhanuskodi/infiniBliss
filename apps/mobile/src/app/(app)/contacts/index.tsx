import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { Avatar, Button, Chip, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { avatarColor, friendlyError } from "@/lib/circles";
import { useMe } from "@/lib/me";
import { PERSON_COLUMNS, STATUS_LABEL, formatMobile, type PersonRow } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type TagLink = { person_id: string; tags: { name: string } | null };

/** RM's private address book: only their own contacts (enforced by the database). */
export default function Contacts() {
  const { me } = useMe();
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [tagsByPerson, setTagsByPerson] = useState<Record<string, string[]>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("All");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    const [{ data, error }, { data: links }] = await Promise.all([
      supabase.from("people_overview").select(PERSON_COLUMNS).eq("rm_id", me.id).order("full_name"),
      supabase.from("person_tags").select("person_id, tags(name)"),
    ]);
    if (error) return setError(friendlyError(error.message));
    setError(null);
    setRows((data ?? []) as PersonRow[]);
    const map: Record<string, string[]> = {};
    for (const l of (links ?? []) as unknown as TagLink[]) {
      if (l.tags) (map[l.person_id] ??= []).push(l.tags.name);
    }
    setTagsByPerson(map);
  }, [me]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const allTags = useMemo(() => [...new Set(Object.values(tagsByPerson).flat())].sort(), [tagsByPerson]);
  const filters = ["All", "Invited", "Registered", ...allTags];

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return (rows ?? []).filter((r) => {
      if (filter === "Invited" && r.status !== "invited") return false;
      if (filter === "Registered" && r.status !== "registered") return false;
      if (!["All", "Invited", "Registered"].includes(filter) && !tagsByPerson[r.id]?.includes(filter)) return false;
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        (digits.length >= 3 && r.mobile.includes(digits)) ||
        (r.city ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, query, filter, tagsByPerson]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <Screen>
      <TopBar
        title="My contacts"
        subtitle={rows ? `${rows.length} ${rows.length === 1 ? "person" : "people"}` : undefined}
        onBack={back}
      />
      <Field value={query} onChangeText={setQuery} placeholder="Search name, mobile or city" autoCorrect={false} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        {filters.map((f) => (
          <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </ScrollView>
      <ErrorText>{error}</ErrorText>

      <FlatList
        data={shown}
        keyExtractor={(r) => r.id}
        style={{ flex: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ItemSeparatorComponent={() => <View style={s.sep} />}
        ListEmptyComponent={
          rows === null ? undefined : (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{rows.length ? "No matches" : "No contacts yet"}</Text>
              <Text style={s.emptyText}>
                {rows.length ? "Try another search or filter." : "Add the seekers you guide, then send them an invite."}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/contacts/[id]", params: { id: item.id } })}
            style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
          >
            <Avatar name={item.full_name} color={avatarColor(item.id)} size={42} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={s.name} numberOfLines={1}>
                {item.full_name}
              </Text>
              <Text style={s.meta} numberOfLines={1}>
                {formatMobile(item.mobile)}
                {item.city ? ` · ${item.city}` : ""}
                {tagsByPerson[item.id]?.length ? ` · ${tagsByPerson[item.id].join(", ")}` : ""}
              </Text>
            </View>
            <View style={[s.pill, item.status === "registered" && s.pillOn]}>
              <Text style={[s.pillText, item.status === "registered" && { color: colors.indigo }]}>
                {STATUS_LABEL[item.status]}
              </Text>
            </View>
          </Pressable>
        )}
      />
      <Button label="Add contact" onPress={() => router.push("/contacts/new")} />
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  sep: { height: 1, backgroundColor: colors.line },
  name: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: 13 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.line },
  pillOn: { backgroundColor: colors.indigoSoft },
  pillText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  empty: { alignItems: "center", gap: 6, paddingTop: 40 },
  emptyTitle: { color: colors.ink, fontSize: 17, fontWeight: "700" },
  emptyText: { color: colors.muted, fontSize: 14, textAlign: "center" },
});
