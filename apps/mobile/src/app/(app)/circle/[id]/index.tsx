import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ErrorText, LinkButton, TopBar } from "@/components/ui";
import {
  FORMER_MEMBER,
  MESSAGE_COLUMNS,
  avatarColor,
  confirm,
  friendlyError,
  timeLabel,
  type CircleKind,
  type Message,
  uniqueSuffix,
} from "@/lib/circles";
import { isModOrAdmin, useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

const PAGE = 50;

type CircleInfo = { name: string; kind: CircleKind; myRole: "host" | "member" | null };

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useMe();
  const [circle, setCircle] = useState<CircleInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([]); // newest first
  const [names, setNames] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingOlder = useRef(false);
  const known = useRef(new Set<string>());

  // Look up display names for senders we haven't seen yet. A missing profile
  // means the account was deleted -> "Former member".
  const resolveNames = useCallback(async (ids: string[]) => {
    const missing = [...new Set(ids)].filter((x) => !known.current.has(x));
    if (!missing.length) return;
    missing.forEach((x) => known.current.add(x));
    const { data } = await supabase.from("profiles").select("account_id, display_name").in("account_id", missing);
    const found: Record<string, string> = {};
    for (const x of missing) found[x] = FORMER_MEMBER;
    for (const p of data ?? []) found[p.account_id] = p.display_name?.trim() || "Member";
    setNames((n) => ({ ...n, ...found }));
  }, []);

  const markRead = useCallback(() => {
    if (id) supabase.rpc("mark_circle_read", { p_circle: id });
  }, [id]);

  // Initial load.
  useEffect(() => {
    if (!id || !me) return;
    let cancelled = false;
    (async () => {
      const [c, mine, msgs] = await Promise.all([
        supabase.from("circles").select("name, kind").eq("id", id).maybeSingle(),
        supabase.from("circle_members").select("role").eq("circle_id", id).eq("account_id", me.id).maybeSingle(),
        supabase
          .from("messages")
          .select(MESSAGE_COLUMNS)
          .eq("circle_id", id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(PAGE),
      ]);
      if (cancelled) return;
      setLoading(false);
      if (c.error || msgs.error || !c.data) {
        setError(friendlyError(c.error?.message ?? msgs.error?.message) ?? "This circle isn't available.");
        return;
      }
      setCircle({ name: c.data.name, kind: c.data.kind, myRole: mine.data?.role ?? null });
      const rows = (msgs.data ?? []) as Message[];
      setMessages(rows);
      setHasMore(rows.length === PAGE);
      resolveNames(rows.map((m) => m.sender_id));
      markRead();
    })();
    return () => {
      cancelled = true;
    };
  }, [id, me, resolveNames, markRead]);

  // Live updates for this circle.
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`circle:${id}:${uniqueSuffix()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `circle_id=eq.${id}` },
        (payload) => {
          const m = payload.new as Message;
          setMessages((list) => (list.some((x) => x.id === m.id) ? list : [m, ...list]));
          resolveNames([m.sender_id]);
          markRead();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `circle_id=eq.${id}` },
        (payload) => {
          const m = payload.new as Message;
          setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, resolveNames, markRead]);

  async function loadOlder() {
    if (!hasMore || loadingOlder.current || !messages.length) return;
    loadingOlder.current = true;
    const oldest = messages[messages.length - 1];
    const { data } = await supabase
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("circle_id", id)
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE);
    const rows = (data ?? []) as Message[];
    setMessages((list) => [...list, ...rows.filter((r) => !list.some((x) => x.id === r.id))]);
    setHasMore(rows.length === PAGE);
    resolveNames(rows.map((m) => m.sender_id));
    loadingOlder.current = false;
  }

  async function send() {
    const body = text.trim();
    if (!body || !id) return;
    setSending(true);
    setError(null);
    const { data, error } = await supabase
      .from("messages")
      .insert({ circle_id: id, body })
      .select(MESSAGE_COLUMNS)
      .single();
    setSending(false);
    if (error || !data) {
      setError(friendlyError(error?.message) ?? "Message not sent.");
      return;
    }
    setText("");
    const m = data as Message;
    setMessages((list) => (list.some((x) => x.id === m.id) ? list : [m, ...list]));
    resolveNames([m.sender_id]);
  }

  const canModerate = circle?.myRole === "host" || isModOrAdmin(me?.role);

  function onLongPress(m: Message) {
    if (m.deleted_at) return;
    if (m.sender_id !== me?.id && !canModerate) return;
    confirm("Remove message?", "Everyone in the circle will see “Message removed”.", "Remove", async () => {
      const { error } = await supabase.rpc("delete_message", { p_message: m.id });
      if (error) setError(friendlyError(error.message));
      else
        setMessages((list) =>
          list.map((x) => (x.id === m.id ? { ...x, body: "", deleted_at: new Date().toISOString() } : x)),
        );
    });
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.top}>
          <TopBar
            title={circle?.name ?? ""}
            subtitle={circle?.kind === "rm_connect" ? "RM Connect" : "Circle"}
            onBack={back}
            right={
              circle ? (
                <LinkButton
                  label="Members"
                  onPress={() => router.push({ pathname: "/circle/[id]/members", params: { id: id! } })}
                />
              ) : undefined
            }
          />
        </View>

        {loading ? (
          <ActivityIndicator style={{ flex: 1 }} color={colors.ink} />
        ) : (
          <FlatList
            data={messages}
            inverted
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={s.list}
            onEndReached={loadOlder}
            onEndReachedThreshold={0.3}
            renderItem={({ item, index }) => {
              const older = messages[index + 1];
              const grouped = older && older.sender_id === item.sender_id && !older.deleted_at &&
                new Date(item.created_at).getTime() - new Date(older.created_at).getTime() < 5 * 60_000;
              return (
                <Bubble
                  m={item}
                  mine={item.sender_id === me?.id}
                  name={grouped ? null : (names[item.sender_id] ?? "")}
                  onLongPress={() => onLongPress(item)}
                />
              );
            }}
            ListEmptyComponent={
              circle ? (
                <View style={s.empty}>
                  <Text style={s.emptyText}>No messages yet. Say namaste 🙏</Text>
                </View>
              ) : undefined
            }
          />
        )}

        <View style={s.composerWrap}>
          <ErrorText>{error}</ErrorText>
          {circle && circle.myRole ? (
            <View style={s.composer}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message"
                placeholderTextColor={colors.muted}
                multiline
                maxLength={4000}
                style={s.input}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                onPress={send}
                disabled={!text.trim() || sending}
                style={[s.send, (!text.trim() || sending) && { opacity: 0.4 }]}
              >
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.sendText}>↑</Text>}
              </Pressable>
            </View>
          ) : circle ? (
            <Text style={s.readOnly}>You're viewing this circle as a moderator. Join it to post.</Text>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({
  m,
  mine,
  name,
  onLongPress,
}: {
  m: Message;
  mine: boolean;
  name: string | null;
  onLongPress: () => void;
}) {
  const removed = !!m.deleted_at;
  return (
    <View style={[s.bubbleRow, mine ? { alignItems: "flex-end" } : { alignItems: "flex-start" }, name !== null && { marginTop: 10 }]}>
      {!mine && name ? (
        <Text style={[s.sender, { color: name === FORMER_MEMBER ? colors.muted : avatarColor(m.sender_id) }]}>{name}</Text>
      ) : null}
      <Pressable
        onLongPress={onLongPress}
        delayLongPress={350}
        style={[s.bubble, mine ? s.mine : s.theirs, removed && s.removed]}
      >
        <Text style={[s.body, mine && !removed && { color: "#fff" }, removed && s.removedText]}>
          {removed ? "Message removed" : m.body}
        </Text>
        <Text style={[s.time, mine && !removed && { color: "rgba(255,255,255,0.7)" }]}>{timeLabel(m.created_at)}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  top: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  list: { paddingHorizontal: 12, paddingVertical: 12, flexGrow: 1 },
  bubbleRow: { marginTop: 3 },
  sender: { fontSize: 12, fontWeight: "700", marginBottom: 3, marginHorizontal: 6 },
  bubble: { maxWidth: "82%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
  mine: { backgroundColor: colors.ink, borderBottomRightRadius: 6 },
  theirs: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 6 },
  removed: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.line },
  body: { color: colors.ink, fontSize: 16, lineHeight: 21 },
  removedText: { color: colors.muted, fontStyle: "italic" },
  time: { color: colors.muted, fontSize: 11, alignSelf: "flex-end" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", transform: [{ scaleY: -1 }] },
  emptyText: { color: colors.muted, fontSize: 15 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8, gap: 4, borderTopWidth: 1, borderTopColor: colors.line },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    maxHeight: 120,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
    color: colors.ink,
  },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.indigo, alignItems: "center", justifyContent: "center" },
  sendText: { color: "#fff", fontSize: 20, fontWeight: "700" },
  readOnly: { color: colors.muted, fontSize: 13, textAlign: "center", paddingVertical: 8 },
});
