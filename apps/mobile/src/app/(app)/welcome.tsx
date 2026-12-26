import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";

import { Avatar, BrandMark, Button, ErrorText, Field, Heading, Screen } from "@/components/ui";
import { avatarColor, friendlyError } from "@/lib/circles";
import { useMe } from "@/lib/me";
import type { RmOption } from "@/lib/people";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

const NOT_SURE = "not-sure";

/** First sign-in of a new seeker: name + choose a Relationship Manager (or "I'm not sure"). */
export default function Welcome() {
  const { me, refresh } = useMe();
  const [name, setName] = useState("");
  const [rms, setRms] = useState<RmOption[] | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me?.display_name) setName((n) => n || me.display_name);
  }, [me]);

  useEffect(() => {
    supabase.rpc("list_active_rms").then(({ data, error }) => {
      if (error) setError(friendlyError(error.message));
      setRms((data ?? []) as RmOption[]);
    });
  }, []);

  async function finish() {
    setSaving(true);
    setError(null);
    const { error } = await supabase.rpc("complete_registration", {
      p_full_name: name.trim(),
      p_rm: choice === NOT_SURE ? null : choice,
    });
    if (error) {
      setSaving(false);
      setError(friendlyError(error.message));
      return;
    }
    await refresh();
    setSaving(false);
    router.replace("/");
  }

  const options: (RmOption | typeof NOT_SURE)[] = [...(rms ?? []), NOT_SURE];

  return (
    <Screen>
      <BrandMark />
      <Heading
        eyebrow="Welcome to infiniBliss"
        title="Let's get you connected"
        subtitle="Your Relationship Manager (RM) is your personal guide in the community."
      />

      <View style={{ gap: 8 }}>
        <Text style={s.label}>Your name</Text>
        <Field value={name} onChangeText={setName} placeholder="Full name" maxLength={120} autoComplete="name" />
      </View>

      <Text style={s.label}>Choose your Relationship Manager</Text>
      {rms === null ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <FlatList
          data={options}
          keyExtractor={(o) => (o === NOT_SURE ? NOT_SURE : o.account_id)}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 8 }}
          renderItem={({ item }) => {
            const id = item === NOT_SURE ? NOT_SURE : item.account_id;
            const selected = choice === id;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setChoice(id)}
                style={[s.option, selected && s.optionOn]}
              >
                {item === NOT_SURE ? (
                  <>
                    <Avatar name="?" color={colors.muted} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.optName}>I'm not sure</Text>
                      <Text style={s.optHint}>Our team will connect you with an RM.</Text>
                    </View>
                  </>
                ) : (
                  <>
                    {item.avatar_url ? (
                      <Image source={{ uri: item.avatar_url }} style={s.photo} />
                    ) : (
                      <Avatar name={item.display_name} color={avatarColor(item.account_id)} size={40} />
                    )}
                    <Text style={[s.optName, { flex: 1 }]}>{item.display_name}</Text>
                  </>
                )}
                <View style={[s.radio, selected && s.radioOn]} />
              </Pressable>
            );
          }}
        />
      )}

      <ErrorText>{error}</ErrorText>
      <Button label="Continue" onPress={finish} loading={saving} disabled={!name.trim() || !choice} />
    </Screen>
  );
}

const s = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  optionOn: { borderColor: colors.indigo, backgroundColor: colors.indigoSoft },
  optName: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  optHint: { color: colors.muted, fontSize: 13 },
  photo: { width: 40, height: 40, borderRadius: 20 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line },
  radioOn: { borderColor: colors.indigo, backgroundColor: colors.indigo },
});
