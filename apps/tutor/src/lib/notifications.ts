import "server-only";
import { cache } from "react";
import { createClient } from "@skolopals/shared/supabase/server";

/** The only portal in this app; kept as a type so the shared notification components read the same. */
export type Portal = "tutor";

/** Something that needs the person, and the page where they deal with it. */
export type AttentionItem = { id: string; title: string; detail: string; href: string; at: string | null };

/** A message from the centre: read in full on the notifications page, nothing to go and do. */
export type Update = { id: string; title: string; body: string; at: string };

async function unreadThreads(portal: Portal): Promise<AttentionItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("v_my_threads")
    .select("id, subject, learner_name, last_message, last_message_at, unread_count")
    .gt("unread_count", 0)
    .order("last_message_at", { ascending: false, nullsFirst: false });
  return (data ?? []).map((t) => ({
    id: `thread:${t.id}`,
    title: `New message: ${t.subject || "Conversation"}`,
    detail: t.last_message ?? (t.learner_name ? `About ${t.learner_name}` : ""),
    href: `/${portal}/messages?thread=${t.id}`,
    at: t.last_message_at,
  }));
}

export async function getUpdates(): Promise<Update[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("notification_recipients")
    .select("notification_id, notifications(title, body, created_at)")
    .is("read_at", null);
  return (data ?? [])
    .flatMap((r) => (r.notifications ? [{ id: r.notification_id, title: r.notifications.title, body: r.notifications.body, at: r.notifications.created_at }] : []))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** A tutor's to-do list is their unread conversations. */
export async function getAttention(portal: Portal): Promise<AttentionItem[]> {
  return unreadThreads(portal);
}

/** What the bell counts: things to do plus unread updates. Cached per request: the shell renders the bell twice. */
export const attentionCount = cache(async (portal: Portal) => {
  const [items, updates] = await Promise.all([getAttention(portal), getUpdates()]);
  return items.length + updates.length;
});
