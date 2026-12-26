import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Avatar, BrandMark, Button, Chip, ErrorText } from "@/components/ui";
import { avatarColor, friendlyError, timeLabel, uniqueSuffix, type InboxRow } from "@/lib/circles";
import { isStaff, useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

const FILTERS = ["All", "Unread", "Circles", "RM Connect"] as const;
type Filter = (typeof FILTERS)[number];

export default function Inbox() {
  const { me, reg } = useMe();
  const [rows, setRows] = useState<InboxRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_circles");
    if (error) setError(friendlyError(error.message));
    else {
      setError(null);
      setRows((data ?? []) as InboxRow[]);
    }
  }, []);

  // Reload whenever the inbox comes back into view (e.g. after reading a circle).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Live: any new message or membership change I can see -> refresh (debounced).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!me) return;
    const kick = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(load, 400);
    };
    const channel = supabase
      .channel(`inbox:${me.id}:${uniqueSuffix()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, kick)
      .on("postgres_changes", { event: "*", schema: "public", table: "circle_members", filter: `account_id=eq.${me.id}` }, kick)
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [me, load]);

  const shown = useMemo(() => {
    const all = rows ?? [];
    switch (filter) {
      case "Unread":
        return all.filter((r) => r.unread > 0);
      case "Circles":
        return all.filter((r) => r.kind === "community");
      case "RM Connect":
        return all.filter((r) => r.kind === "rm_connect");
      default:
        return all;
    }
  }, [rows, filter]);

  const totalUnread = (rows ?? []).reduce((n, r) => n + Number(r.unread), 0);
  const firstName = me?.display_name.trim().split(/\s+/)[0];

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.wrap}>
        <View style={s.header}>
          <BrandMark />
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>Your space</Text>
            <Text style={s.title} numberOfLines={1}>
              {firstName ? `Namaste, ${firstName}` : "Namaste"}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Profile" onPress={() => router.push("/profile")}>
            <Avatar name={me?.display_name || "?"} color={colors.ink} size={40} />
          </Pressable>
        </View>

        {me?.role === "rm" || me?.role === "admin" ? (
          <View style={s.shortcuts}>
            {me.role === "rm" ? <Shortcut label="My contacts" onPress={() => router.push("/contacts")} /> : null}
            {me.role === "admin" ? <Shortcut label="Admin" onPress={() => router.push("/admin")} /> : null}
          </View>
        ) : me?.role === "seeker" && reg && (reg.rm_name || reg.awaiting_rm) ? (
          <View style={s.rmCard}>
            <Text style={s.rmLabel}>Your Relationship Manager</Text>
            <Text style={s.rmName}>{reg.rm_name ?? "We're connecting you with an RM"}</Text>
          </View>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ flexGrow: 0 }}>
          {FILTERS.map((f) => (
            <Chip
              key={f}
              label={f === "Unread" && totalUnread ? `Unread · ${totalUnread}` : f}
              active={filter === f}
              onPress={() => setFilter(f)}
            />
          ))}
        </ScrollView>

        <ErrorText>{error}</ErrorText>

        <FlatList
          data={shown}
          keyExtractor={(r) => r.id}
          style={{ flex: 1 }}
          contentContainerStyle={shown.length ? undefined : { flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          renderItem={({ item }) => <Row row={item} />}
          ListEmptyComponent={
            rows === null ? undefined : (
              <View style={s.empty}>
                <Text style={s.emptyTitle}>
                  {filter === "All" ? "You're not in any circles yet" : "Nothing here"}
                </Text>
                <Text style={s.emptyText}>
                  {filter === "All"
                    ? "Ask your RM or circle host for a join code."
                    : "Try another filter."}
                </Text>
              </View>
            )
          }
        />

        <View style={s.actions}>
          <View style={{ flex: 1 }}>
            <Button label="Join with code" variant="ghost" onPress={() => router.push("/circles/join")} />
          </View>
          {isStaff(me?.role) ? (
            <View style={{ flex: 1 }}>
              <Button label="New circle" onPress={() => router.push("/circles/new")} />
            </View>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

function Shortcut({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.shortcut, pressed && { opacity: 0.7 }]}>
      <Text style={s.shortcutText}>{label}</Text>
      <Text style={s.shortcutArrow}>›</Text>
    </Pressable>
  );
}

function Row({ row }: { row: InboxRow }) {
  const preview = row.last_at
    ? row.last_deleted
      ? "Message removed"
      : `${row.last_sender_name}: ${row.last_body}`
    : row.description || "No messages yet";
  const unread = Number(row.unread);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/circle/[id]", params: { id: row.id } })}
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
    >
      <Avatar name={row.name} color={avatarColor(row.id)} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={s.rowTop}>
          <Text style={s.rowName} numberOfLines={1}>
            {row.name}
          </Text>
          <Text style={[s.time, unread > 0 && { color: colors.indigo }]}>{timeLabel(row.last_at)}</Text>
        </View>
        <View style={s.rowTop}>
          <Text style={[s.preview, unread > 0 && { color: colors.ink }]} numberOfLines={1}>
            {row.kind === "rm_connect" ? "RM Connect · " : ""}
            {preview}
          </Text>
          {unread > 0 ? (
            <View style={s.badge}>
              <Text style={s.badgeText}>{unread > 99 ? "99+" : unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  wrap: { flex: 1, paddingHorizontal: 20, paddingTop: 12, gap: 14, maxWidth: 560, width: "100%", alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  eyebrow: { color: colors.indigo, fontWeight: "700", fontSize: 13 },
  title: { color: colors.ink, fontSize: 24, fontWeight: "700" },
  chips: { gap: 8, paddingVertical: 2 },
  shortcuts: { flexDirection: "row", gap: 8 },
  shortcut: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  shortcutText: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: "700" },
  shortcutArrow: { color: colors.muted, fontSize: 20 },
  rmCard: { backgroundColor: colors.indigoSoft, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
  rmLabel: { color: colors.indigo, fontSize: 12, fontWeight: "700" },
  rmName: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowName: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: "700" },
  time: { color: colors.muted, fontSize: 12 },
  preview: { flex: 1, color: colors.muted, fontSize: 14 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.indigo,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  sep: { height: 1, backgroundColor: colors.line, marginLeft: 56 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 24 },
  emptyTitle: { color: colors.ink, fontSize: 17, fontWeight: "700", textAlign: "center" },
  emptyText: { color: colors.muted, fontSize: 14, textAlign: "center" },
  actions: { flexDirection: "row", gap: 12, paddingBottom: 12 },
});
