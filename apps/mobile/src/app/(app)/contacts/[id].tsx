import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";

import { Avatar, Button, Chip, ErrorText, Field, LinkButton, Screen, TopBar } from "@/components/ui";
import { avatarColor, confirm, friendlyError, timeLabel } from "@/lib/circles";
import { useMe } from "@/lib/me";
import { PERSON_COLUMNS, STATUS_LABEL, formatMobile, inviteMessage, programLabel, type PersonRow, type Program } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type Note = { id: number; body: string; created_at: string };
type Tag = { id: string; name: string };
type Participation = { status: string; programs: Pick<Program, "name" | "start_date" | "year" | "location"> | null };

export default function ContactDetail() {
  const { id, invite } = useLocalSearchParams<{ id: string; invite?: string }>();
  const { me } = useMe();
  const [person, setPerson] = useState<PersonRow | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [myTags, setMyTags] = useState<Tag[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [programs, setPrograms] = useState<Participation[]>([]);
  const [note, setNote] = useState("");
  const [newTag, setNewTag] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", city: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const [p, n, t, pt, pr] = await Promise.all([
      supabase.from("people_overview").select(PERSON_COLUMNS).eq("id", id).maybeSingle(),
      supabase.from("rm_contact_notes").select("id, body, created_at").eq("person_id", id).order("created_at", { ascending: false }),
      supabase.from("tags").select("id, name").order("name"),
      supabase.from("person_tags").select("tag_id").eq("person_id", id),
      supabase.from("program_participants").select("status, programs(name, start_date, year, location)").eq("person_id", id),
    ]);
    const err = p.error ?? n.error ?? t.error ?? pt.error ?? pr.error;
    if (err) return setError(friendlyError(err.message));
    if (!p.data) return setMissing(true);
    const row = p.data as PersonRow;
    setPerson(row);
    setForm({ full_name: row.full_name, email: row.email ?? "", city: row.city ?? "" });
    setNotes((n.data ?? []) as Note[]);
    setMyTags((t.data ?? []) as Tag[]);
    setTagIds((pt.data ?? []).map((x) => x.tag_id as string));
    setPrograms((pr.data ?? []) as unknown as Participation[]);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/contacts"));

  async function sendInvite() {
    if (!person) return;
    await Share.share({ message: inviteMessage(person.full_name, me?.display_name ?? "", person.mobile) });
  }

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setError(friendlyError(error.message));
    else await load();
    return !error;
  }

  const addNote = async () => {
    if (await run(() => supabase.from("rm_contact_notes").insert({ person_id: id, body: note.trim() }))) setNote("");
  };

  const toggleTag = (tag: Tag) =>
    run(() =>
      tagIds.includes(tag.id)
        ? supabase.from("person_tags").delete().eq("person_id", id).eq("tag_id", tag.id)
        : supabase.from("person_tags").insert({ person_id: id, tag_id: tag.id }),
    );

  async function addTag() {
    const name = newTag.trim();
    if (!name) return;
    const existing = myTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    const ok = await run(async () => {
      let tagId = existing?.id;
      if (!tagId) {
        const { data, error } = await supabase.from("tags").insert({ name }).select("id").single();
        if (error) return { error };
        tagId = data.id as string;
      }
      if (tagIds.includes(tagId)) return { error: null };
      return supabase.from("person_tags").insert({ person_id: id, tag_id: tagId });
    });
    if (ok) setNewTag("");
  }

  async function saveDetails() {
    const ok = await run(() =>
      supabase
        .from("people")
        .update({
          full_name: form.full_name.trim(),
          email: form.email.trim().toLowerCase() || null,
          city: form.city.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id),
    );
    if (ok) setEditing(false);
  }

  if (missing) {
    return (
      <Screen>
        <TopBar title="Contact" onBack={back} />
        <Text style={s.muted}>This contact isn't available. It may have been moved to another RM by an Admin.</Text>
      </Screen>
    );
  }
  if (!person) {
    return (
      <Screen>
        <TopBar title="Contact" onBack={back} />
        {error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator color={colors.ink} />}
      </Screen>
    );
  }

  const invited = person.status === "invited";

  return (
    <Screen>
      <TopBar title={person.full_name} subtitle={STATUS_LABEL[person.status]} onBack={back} />
      <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <View style={s.headRow}>
            <Avatar name={person.full_name} color={avatarColor(person.id)} size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.mobile} selectable>
                {formatMobile(person.mobile)}
              </Text>
              {person.email ? <Text style={s.muted}>{person.email}</Text> : null}
              {person.city ? <Text style={s.muted}>{person.city}</Text> : null}
            </View>
            {invited && !editing ? <LinkButton label="Edit" onPress={() => setEditing(true)} /> : null}
          </View>
          {editing ? (
            <View style={{ gap: 8 }}>
              <Field value={form.full_name} onChangeText={(v) => setForm({ ...form, full_name: v })} placeholder="Full name" />
              <Field value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} placeholder="Email" autoCapitalize="none" keyboardType="email-address" />
              <Field value={form.city} onChangeText={(v) => setForm({ ...form, city: v })} placeholder="City" />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Save" onPress={saveDetails} loading={busy} disabled={!form.full_name.trim()} />
                </View>
              </View>
            </View>
          ) : null}
          {invited ? (
            <>
              <Text style={s.muted}>
                {invite ? "Contact added. " : ""}They haven't joined yet. Send them the invite with the download link and sign-in steps.
              </Text>
              <Button label="Send invite" onPress={sendInvite} />
            </>
          ) : (
            <Text style={s.muted}>Joined infiniBliss. Only an Admin can change their details or mobile number.</Text>
          )}
        </View>

        <Section title="Tags" hint="Private to you">
          <View style={s.wrap}>
            {myTags.map((t) => (
              <Chip key={t.id} label={t.name} active={tagIds.includes(t.id)} onPress={() => toggleTag(t)} />
            ))}
          </View>
          <View style={s.inline}>
            <View style={{ flex: 1 }}>
              <Field value={newTag} onChangeText={setNewTag} placeholder="New tag, e.g. First Timer" maxLength={40} onSubmitEditing={addTag} />
            </View>
            <Pressable accessibilityRole="button" onPress={addTag} disabled={!newTag.trim()} style={s.add}>
              <Text style={s.addText}>Add</Text>
            </Pressable>
          </View>
        </Section>

        <Section title="Programs">
          {programs.length ? (
            programs.map((p, i) => (
              <View key={i} style={s.line}>
                <Text style={s.lineTitle}>{p.programs?.name ?? "Program"}</Text>
                <Text style={s.muted}>
                  {[p.programs ? programLabel(p.programs) : "", p.status === "attended" ? "Attended" : "Registered"]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
            ))
          ) : (
            <Text style={s.muted}>No programs recorded yet. Admins add these.</Text>
          )}
        </Section>

        <Section title="Notes" hint="Private to you">
          <Field value={note} onChangeText={setNote} placeholder="Add a note" multiline maxLength={2000} style={{ minHeight: 70 }} />
          <Button label="Save note" variant="ghost" onPress={addNote} loading={busy} disabled={!note.trim()} />
          {notes.map((n) => (
            <View key={n.id} style={s.line}>
              <Text style={s.noteBody}>{n.body}</Text>
              <View style={s.inline}>
                <Text style={[s.muted, { flex: 1 }]}>{timeLabel(n.created_at)}</Text>
                <LinkButton
                  label="Delete"
                  onPress={() =>
                    confirm("Delete note?", "This can't be undone.", "Delete", () =>
                      run(() => supabase.from("rm_contact_notes").delete().eq("id", n.id)),
                    )
                  }
                />
              </View>
            </View>
          ))}
        </Section>
        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </Screen>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.section}>
        {title}
        {hint ? <Text style={s.sectionHint}>  {hint}</Text> : null}
      </Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.line },
  headRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  mobile: { color: colors.ink, fontSize: 18, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  section: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  sectionHint: { color: colors.muted, fontSize: 12, fontWeight: "500" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  add: { paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: colors.ink },
  addText: { color: "#fff", fontWeight: "700" },
  line: { backgroundColor: colors.card, borderRadius: 14, padding: 12, gap: 4, borderWidth: 1, borderColor: colors.line },
  lineTitle: { color: colors.ink, fontWeight: "600", fontSize: 15 },
  noteBody: { color: colors.ink, fontSize: 15, lineHeight: 21 },
});
