import { Alert, Platform } from "react-native";

export type CircleKind = "community" | "rm_connect";

export type InboxRow = {
  id: string;
  name: string;
  description: string;
  kind: CircleKind;
  my_role: "host" | "member";
  member_count: number;
  last_body: string | null;
  last_sender_name: string | null;
  last_deleted: boolean | null;
  last_at: string | null;
  unread: number;
};

export type Message = {
  id: number;
  circle_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  deleted_at: string | null;
};

export const MESSAGE_COLUMNS = "id, circle_id, sender_id, body, created_at, deleted_at";

/** Shown for people whose account no longer exists. */
export const FORMER_MEMBER = "Former member";

export function timeLabel(iso: string | null, now = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** Cross-platform yes/no (Alert.alert does nothing on web). */
export function confirm(title: string, message: string, yesLabel: string, onYes: () => void) {
  if (Platform.OS === "web") {
    if (globalThis.confirm?.(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: yesLabel, style: "destructive", onPress: onYes },
  ]);
}

/** Turns database errors into short, friendly text. */
export function friendlyError(message?: string | null): string | null {
  if (!message) return null;
  if (/network|fetch/i.test(message)) return "No connection. Please try again.";
  return message.charAt(0).toUpperCase() + message.slice(1);
}

const AVATAR_COLORS = ["#4F46E5", "#F97316", "#0F766E", "#BE185D", "#7C3AED", "#0369A1", "#B45309"];
export function avatarColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}
export const initial = (name: string) => (name.trim()[0] ?? "•").toUpperCase();

/**
 * supabase.channel(name) returns an existing channel with the same name, and
 * removal is asynchronous; a screen that remounts quickly would get the old,
 * already-subscribed channel and crash when adding listeners. A unique suffix
 * gives every mount its own channel.
 */
let channelSeq = 0;
export const uniqueSuffix = () => `${Date.now().toString(36)}${(channelSeq++).toString(36)}`;
