import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, Chip, ErrorText, Field, LinkButton, Screen, TopBar } from "@/components/ui";
import { confirm, friendlyError } from "@/lib/circles";
import { ROLE_LABEL, useMe, type Role } from "@/lib/me";
import {
  PERSON_COLUMNS,
  STATUS_LABEL,
  formatMobile,
  type PersonRow,
  type Program,
  type RmOption,
} from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

type History = { id: number; rm_id: string; assigned_at: string; ended_at: string | null; reason: string | null };
type Participation = { program_id: string; status: "registered" | "attended" };

const ROLES: Role[] = ["seeker", "rm", "moderator", "admin"];
const date = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

export default function AdminPerson() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useMe();
  const [person, setPerson] = useState<PersonRow | null>(null);
  const [rms, setRms] = useState<RmOption[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [parts, setParts] = useState<Participation[]>([]);
  const [role, setRole] = useState<Role | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [form, setForm] = useState({ full_name: "", email: "", city: "", mobile: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const p = await supabase.from("people_overview").select(PERSON_COLUMNS).eq("id", id).single();
    if (p.error) return setError(friendlyError(p.error.message));
    const row = p.data as PersonRow;
    const [r, h, pr, pp, acct] = await Promise.all([
      supabase.rpc("list_active_rms"),
      supabase.from("rm_assignments").select("id, rm_id, assigned_at, ended_at, reason").eq("person_id", id).order("assigned_at", { ascending: false }),
      supabase.from("programs").select("*").is("archived_at", null).order("start_date", { ascending: false, nullsFirst: false }),
      supabase.from("program_participants").select("program_id, status").eq("person_id", id),
      row.account_id ? supabase.from("accounts").select("role").eq("id", row.account_id).single() : Promise.resolve({ data: null }),
    ]);
    const hist = (h.data ?? []) as History[];
    const ids = [...new Set(hist.map((x) => x.rm_id))];
    const { data: profs } = ids.length
      ? await supabase.from("profiles").select("account_id, display_name").in("account_id", ids)
      : { data: [] };
    setPerson(row);
    setForm({ full_name: row.full_name, email: row.email ?? "", city: row.city ?? "", mobile: formatMobile(row.mobile) });
    setRms((r.data ?? []) as RmOption[]);
    setHistory(hist);
    setPrograms((pr.data ?? []) as Program[]);
    setParts((pp.data ?? []) as Participation[]);
    setRole((acct.data?.role as Role) ?? null);
    setNames(Object.fromEntries((profs ?? []).map((x) => [x.account_id, x.display_name || "Former RM"])));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setError(friendlyError(error.message));
    else {
      if (done) setNotice(done);
      await load();
    }
    return !error;
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/admin"));

  if (!person) {
    return (
      <Screen>
        <TopBar title="Person" onBack={back} />
        {error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator color={colors.ink} />}
      </Screen>
    );
  }

  const transfer = !!person.rm_id;
  const chosen = rms.find((r) => r.account_id === pick);

  function assign() {
    if (!pick || !chosen) return;
    const go = () =>
      run(async () => {
        const res = await supabase.rpc("admin_set_rm", { p_person: id, p_rm: pick, p_reason: reason.trim() || null });
        if (!res.error) {
          setPick(null);
          setReason("");
        }
        return res;
      }, `${person!.full_name} is now with ${chosen.display_name}.`);
    if (transfer) {
      confirm(
        "Transfer seeker?",
        `${person!.full_name} moves from ${person!.rm_name ?? "their RM"} to ${chosen.display_name}. The previous RM loses access to this contact and their notes.`,
        "Transfer",
        go,
      );
    } else go();
  }

  const toggleProgram = (prog: Program) => {
    const has = parts.find((x) => x.program_id === prog.id);
    return run(() =>
      has
        ? has.status === "registered"
          ? supabase.from("program_participants").update({ status: "attended" }).eq("program_id", prog.id).eq("person_id", id)
          : supabase.from("program_participants").delete().eq("program_id", prog.id).eq("person_id", id)
        : supabase.from("program_participants").insert({ program_id: prog.id, person_id: id, status: "registered" }),
    );
  };

  return (
    <Screen>
      <TopBar title={person.full_name} subtitle={`${STATUS_LABEL[person.status]} · ${formatMobile(person.mobile)}`} onBack={back} />
      <ScrollView contentContainerStyle={{ gap: 20, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        {notice ? <Text style={s.notice}>{notice}</Text> : null}
        <ErrorText>{error}</ErrorText>

        <Section title={transfer ? "Relationship Manager" : "Assign a Relationship Manager"}>
          <Text style={s.muted}>
            {transfer ? `Currently with ${person.rm_name ?? "an RM"} since ${date(person.assigned_at!)}.` : "This person has no RM yet."}
          </Text>
          <View style={s.wrap}>
            {rms
              .filter((r) => r.account_id !== person.rm_id)
              .map((r) => (
                <Chip key={r.account_id} label={r.display_name} active={pick === r.account_id} onPress={() => setPick(r.account_id)} />
              ))}
          </View>
          {rms.length === 0 ? <Text style={s.muted}>No active RMs yet. Make someone an RM first.</Text> : null}
          {pick && transfer ? (
            <Field value={reason} onChangeText={setReason} placeholder="Reason for transfer (required)" maxLength={300} />
          ) : null}
          {pick ? (
            <Button
              label={transfer ? `Transfer to ${chosen?.display_name}` : `Assign to ${chosen?.display_name}`}
              onPress={assign}
              loading={busy}
              disabled={transfer && !reason.trim()}
            />
          ) : null}
          {history.length ? (
            <View style={{ gap: 6 }}>
              <Text style={s.sub}>History</Text>
              {history.map((h) => (
                <Text key={h.id} style={s.muted}>
                  {names[h.rm_id] ?? "Former RM"}: {date(h.assigned_at)} – {h.ended_at ? date(h.ended_at) : "now"}
                  {h.reason ? ` · ${h.reason}` : ""}
                </Text>
              ))}
            </View>
          ) : null}
        </Section>

        <Section title="Programs" hint="Tap: registered → attended → remove">
          <View style={s.wrap}>
            {programs.map((p) => {
              const has = parts.find((x) => x.program_id === p.id);
              return (
                <Chip
                  key={p.id}
                  label={has ? `${p.name} · ${has.status === "attended" ? "Attended" : "Registered"}` : p.name}
                  active={!!has}
                  onPress={() => toggleProgram(p)}
                />
              );
            })}
          </View>
          {programs.length === 0 ? <Text style={s.muted}>No programs yet. Add them under Admin → Programs.</Text> : null}
        </Section>

        <Section title="Details">
          <Field value={form.full_name} onChangeText={(v) => setForm({ ...form, full_name: v })} placeholder="Full name" />
          <Field value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} placeholder="Email" autoCapitalize="none" keyboardType="email-address" />
          <Field value={form.city} onChangeText={(v) => setForm({ ...form, city: v })} placeholder="City" />
          <Button
            label="Save details"
            variant="ghost"
            loading={busy}
            disabled={!form.full_name.trim()}
            onPress={() =>
              run(
                () =>
                  supabase
                    .from("people")
                    .update({
                      full_name: form.full_name.trim(),
                      email: form.email.trim().toLowerCase() || null,
                      city: form.city.trim() || null,
                      updated_at: new Date().toISOString(),
                    })
                    .eq("id", id),
                "Details saved.",
              )
            }
          />
          <Text style={s.sub}>Mobile number</Text>
          <Field value={form.mobile} onChangeText={(v) => setForm({ ...form, mobile: v })} keyboardType="phone-pad" />
          <Text style={s.muted}>
            Change only after confirming the new number with the person.
            {person.account_id ? " They also need to sign in with the new number (Supabase → Authentication) for login to follow." : ""}
          </Text>
          <Button
            label="Change mobile"
            variant="ghost"
            loading={busy}
            disabled={form.mobile.replace(/\D/g, "") === person.mobile}
            onPress={() =>
              confirm("Change mobile number?", `New number: ${form.mobile}`, "Change", () =>
                run(() => supabase.rpc("admin_set_mobile", { p_person: id, p_mobile: form.mobile }), "Mobile number changed."),
              )
            }
          />
        </Section>

        {person.account_id && role ? (
          <Section title="Role" hint="Only Admins can change roles">
            <View style={s.wrap}>
              {ROLES.map((r) => (
                <Chip
                  key={r}
                  label={ROLE_LABEL[r]}
                  active={role === r}
                  onPress={() =>
                    r !== role && person.account_id !== me?.id
                      ? confirm(`Make ${person.full_name} ${ROLE_LABEL[r]}?`, "This changes what they can see and do.", "Change", () =>
                          run(() => supabase.rpc("admin_set_role", { target: person.account_id, new_role: r }), `Role changed to ${ROLE_LABEL[r]}.`),
                        )
                      : undefined
                  }
                />
              ))}
            </View>
          </Section>
        ) : (
          <Text style={s.muted}>Not signed up yet. Their role can be set after they join.</Text>
        )}
        <LinkButton label="Back to all people" onPress={() => router.replace("/admin")} />
      </ScrollView>
    </Screen>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.section}>
        {title}
        {hint ? <Text style={s.hint}>  {hint}</Text> : null}
      </Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  section: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  hint: { color: colors.muted, fontSize: 12, fontWeight: "500" },
  sub: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  notice: { color: colors.indigo, backgroundColor: colors.indigoSoft, padding: 12, borderRadius: 12, fontWeight: "600" },
});
