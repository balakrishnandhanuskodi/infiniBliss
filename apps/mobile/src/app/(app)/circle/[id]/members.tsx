import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Avatar, Button, ErrorText, Field, LinkButton, TopBar } from "@/components/ui";
import { formatAccountNumber } from "@/lib/accountNumber";
import { avatarColor, confirm, friendlyError, FORMER_MEMBER } from "@/lib/circles";
import { isModOrAdmin, isStaff, useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type Member = {
  account_id: string;
  display_name: string;
  role: "host" | "member";
  account_number: string | null;
};

export default function Members() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useMe();
  const [members, setMembers] = useState<Member[]>([]);
  const [circle, setCircle] = useState<{ name: string; join_code: string } | null>(null);
  const [acct, setAcct] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const [m, c] = await Promise.all([
      supabase.rpc("circle_member_list", { p_circle: id }),
      supabase.from("circles").select("name, join_code").eq("id", id).maybeSingle(),
    ]);
    if (m.error) setError(friendlyError(m.error.message));
    setMembers((m.data ?? []) as Member[]);
    setCircle(c.data ?? null);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const myRole = members.find((m) => m.account_id === me?.id)?.role;
  const canManage = myRole === "host" || isModOrAdmin(me?.role);
  const showCode = myRole === "host" || isStaff(me?.role);
  const code = circle?.join_code ? `${circle.join_code.slice(0, 4)} ${circle.join_code.slice(4)}` : "";

  async function shareCode() {
    const message = `Join “${circle?.name}” on infiniBliss with code ${code}`;
    if (Platform.OS === "web") {
      await globalThis.navigator?.clipboard?.writeText(message).catch(() => {});
      setNotice("Invite copied to clipboard.");
    } else {
      await Share.share({ message });
    }
  }

  async function add() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error } = await supabase.rpc("add_circle_member", { p_circle: id, p_account_number: acct });
    setBusy(false);
    if (error) return setError(friendlyError(error.message));
    setAcct("");
    setNotice("Added.");
    load();
  }

  function remove(m: Member) {
    const self = m.account_id === me?.id;
    confirm(
      self ? "Leave this circle?" : `Remove ${m.display_name}?`,
      self ? "You can rejoin later with the circle's code." : "They can rejoin only with the code.",
      self ? "Leave" : "Remove",
      async () => {
        const { error } = await supabase.rpc("remove_circle_member", { p_circle: id, p_account: m.account_id });
        if (error) return setError(friendlyError(error.message));
        if (self) router.replace("/");
        else load();
      },
    );
  }

  const back = () =>
    router.canGoBack() ? router.back() : router.replace({ pathname: "/circle/[id]", params: { id: id! } });

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.wrap}>
        <TopBar
          title="Members"
          subtitle={circle ? `${circle.name} · ${members.length}` : undefined}
          onBack={back}
          right={
            <LinkButton label="Open chat" onPress={() => router.replace({ pathname: "/circle/[id]", params: { id: id! } })} />
          }
        />

        {showCode && circle ? (
          <View style={s.card}>
            <Text style={s.label}>Join code</Text>
            <Text style={s.code} selectable>
              {code}
            </Text>
            <Text style={s.hint}>Share this code with people you want in this circle.</Text>
            <Button label="Share invite" variant="ghost" onPress={shareCode} />
          </View>
        ) : null}

        {canManage ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Add by Account Number</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Field value={acct} onChangeText={setAcct} placeholder="IB 1234 567 890" autoCapitalize="characters" autoCorrect={false} />
              </View>
              <View style={{ width: 90 }}>
                <Button label="Add" onPress={add} loading={busy} disabled={acct.replace(/\W/g, "").length !== 12} />
              </View>
            </View>
          </View>
        ) : null}

        <ErrorText>{error}</ErrorText>
        {notice ? <Text style={s.notice}>{notice}</Text> : null}

        <FlatList
          data={members}
          keyExtractor={(m) => m.account_id}
          style={{ flex: 1 }}
          renderItem={({ item }) => {
            const self = item.account_id === me?.id;
            return (
              <View style={s.row}>
                <Avatar
                  name={item.display_name}
                  color={item.display_name === FORMER_MEMBER ? colors.muted : avatarColor(item.account_id)}
                  size={38}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={1}>
                    {item.display_name}
                    {self ? " (you)" : ""}
                  </Text>
                  <Text style={s.meta}>
                    {item.role === "host" ? "Host" : "Member"}
                    {item.account_number ? ` · ${formatAccountNumber(item.account_number)}` : ""}
                  </Text>
                </View>
                {self || (canManage && item.role !== "host") ? (
                  <Pressable accessibilityRole="button" onPress={() => remove(item)} hitSlop={8}>
                    <Text style={s.remove}>{self ? "Leave" : "Remove"}</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  wrap: { flex: 1, padding: 20, gap: 14, maxWidth: 560, width: "100%", alignSelf: "center" },
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 18, gap: 6, borderWidth: 1, borderColor: colors.line },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  code: { color: colors.ink, fontSize: 30, fontWeight: "700", letterSpacing: 4 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  notice: { color: colors.indigo, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  name: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: 13 },
  remove: { color: colors.danger, fontWeight: "600" },
});
