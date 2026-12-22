import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { Button, Chip, ErrorText, Field, Screen, TopBar } from "@/components/ui";
import { friendlyError, type CircleKind } from "@/lib/circles";
import { isStaff, useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

export default function NewCircle() {
  const { me } = useMe();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<CircleKind>(me?.role === "rm" ? "rm_connect" : "community");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me && !isStaff(me.role)) return <Redirect href="/" />;
  const canRm = me?.role === "rm" || me?.role === "admin";

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("create_circle", {
      p_name: name.trim(),
      p_description: description.trim(),
      p_kind: kind,
    });
    setBusy(false);
    if (error || !data) return setError(friendlyError(error?.message) ?? "Could not create the circle.");
    router.replace({ pathname: "/circle/[id]/members", params: { id: data as string } });
  }

  return (
    <Screen>
      <TopBar title="New circle" onBack={() => router.back()} />
      <View style={{ gap: 8 }}>
        <Text style={label}>Name</Text>
        <Field value={name} onChangeText={setName} placeholder="e.g. Morning Satsang" maxLength={80} />
      </View>
      <View style={{ gap: 8 }}>
        <Text style={label}>About (optional)</Text>
        <Field
          value={description}
          onChangeText={setDescription}
          placeholder="What this circle is for"
          maxLength={500}
          multiline
          style={{ minHeight: 90, textAlignVertical: "top" }}
        />
      </View>
      {canRm ? (
        <View style={{ gap: 8 }}>
          <Text style={label}>Type</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip label="Circle" active={kind === "community"} onPress={() => setKind("community")} />
            <Chip label="RM Connect" active={kind === "rm_connect"} onPress={() => setKind("rm_connect")} />
          </View>
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <Button label="Create circle" onPress={create} loading={busy} disabled={!name.trim()} />
    </Screen>
  );
}

const label = { color: colors.muted, fontSize: 13, fontWeight: "600" } as const;
