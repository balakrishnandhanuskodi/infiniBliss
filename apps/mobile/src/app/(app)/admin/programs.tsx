import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";

import { Button, Chip, ErrorText, Field, LinkButton, Screen, TopBar } from "@/components/ui";
import { confirm, friendlyError } from "@/lib/circles";
import { programLabel, type Program } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

const MODES = ["offline", "online", "hybrid"] as const;
const EMPTY = { name: "", category: "", start_date: "", end_date: "", location: "", mode: "offline" as Program["mode"] };
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Admin: programs / events master (spec D11, D21). */
export default function Programs() {
  const [rows, setRows] = useState<(Program & { count: number })[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("programs")
      .select("*, program_participants(count)")
      .is("archived_at", null)
      .order("start_date", { ascending: false, nullsFirst: false });
    if (error) return setError(friendlyError(error.message));
    setRows(
      (data ?? []).map((p) => ({ ...(p as Program), count: (p.program_participants as { count: number }[])?.[0]?.count ?? 0 })),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const datesOk =
    (!form.start_date || isDate(form.start_date)) &&
    (!form.end_date || isDate(form.end_date)) &&
    (!form.start_date || !form.end_date || form.end_date >= form.start_date);

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from("programs").insert({
      name: form.name.trim(),
      category: form.category.trim() || null,
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      year: form.start_date ? Number(form.start_date.slice(0, 4)) : null,
      location: form.location.trim() || null,
      mode: form.mode,
    });
    setBusy(false);
    if (error) return setError(friendlyError(/programs_name_unique/.test(error.message) ? "A program with this name already exists." : error.message));
    setForm(EMPTY);
    setAdding(false);
    load();
  }

  const archive = (p: Program) =>
    confirm("Archive program?", `${p.name} will be hidden from lists. Participation records are kept.`, "Archive", async () => {
      const { error } = await supabase.from("programs").update({ archived_at: new Date().toISOString() }).eq("id", p.id);
      if (error) setError(friendlyError(error.message));
      else load();
    });

  const back = () => (router.canGoBack() ? router.back() : router.replace("/admin"));

  return (
    <Screen>
      <TopBar title="Programs" subtitle="Events and programs seekers take part in" onBack={back} />
      {adding ? (
        <View style={s.form}>
          <Field value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Name, e.g. HDB December 2026" maxLength={120} />
          <Field value={form.category} onChangeText={(v) => setForm({ ...form, category: v })} placeholder="Category, e.g. HDB" maxLength={60} />
          <View style={s.inline}>
            <View style={{ flex: 1 }}>
              <Field value={form.start_date} onChangeText={(v) => setForm({ ...form, start_date: v })} placeholder="Start YYYY-MM-DD" maxLength={10} />
            </View>
            <View style={{ flex: 1 }}>
              <Field value={form.end_date} onChangeText={(v) => setForm({ ...form, end_date: v })} placeholder="End YYYY-MM-DD" maxLength={10} />
            </View>
          </View>
          <Field value={form.location} onChangeText={(v) => setForm({ ...form, location: v })} placeholder="Location" maxLength={120} />
          <View style={s.inline}>
            {MODES.map((m) => (
              <Chip key={m} label={m[0].toUpperCase() + m.slice(1)} active={form.mode === m} onPress={() => setForm({ ...form, mode: m })} />
            ))}
          </View>
          {!datesOk ? <ErrorText>Dates must look like 2026-12-10, and the end can't be before the start.</ErrorText> : null}
          <View style={s.inline}>
            <View style={{ flex: 1 }}>
              <Button label="Cancel" variant="ghost" onPress={() => setAdding(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Save" onPress={save} loading={busy} disabled={!form.name.trim() || !datesOk} />
            </View>
          </View>
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <FlatList
        data={rows ?? []}
        keyExtractor={(p) => p.id}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 8 }}
        ListEmptyComponent={rows === null ? undefined : <Text style={s.muted}>No programs yet.</Text>}
        renderItem={({ item }) => (
          <View style={s.card}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.name}>{item.name}</Text>
              <Text style={s.muted}>
                {[item.category, programLabel(item), item.mode ? item.mode[0].toUpperCase() + item.mode.slice(1) : null, `${item.count} ${item.count === 1 ? "participant" : "participants"}`]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
            <LinkButton label="Archive" onPress={() => archive(item)} />
          </View>
        )}
      />
      {adding ? null : <Button label="Add program" onPress={() => setAdding(true)} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  form: { gap: 8 },
  inline: { flexDirection: "row", gap: 8, alignItems: "center" },
  card: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.line },
  name: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
});
