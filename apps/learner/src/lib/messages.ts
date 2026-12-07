import "server-only";
import { createClient } from "@skolopals/shared/supabase/server";

export async function getThreads() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("v_my_threads")
    .select("*")
    .order("last_message_at", { ascending: false, nullsFirst: false });
  return data ?? [];
}

export async function getThread(threadId: string) {
  const supabase = await createClient();
  const [{ data: thread }, { data: messages }] = await Promise.all([
    supabase.from("message_threads").select("*, learners(full_name)").eq("id", threadId).maybeSingle(),
    // Named FK: message_reads also links messages to profiles, so a bare
    // `profiles(...)` is ambiguous (PGRST201) and returns no messages at all.
    supabase
      .from("messages")
      .select("*, profiles!messages_sender_id_fkey(full_name)")
      .eq("thread_id", threadId)
      .order("created_at"),
  ]);
  // profiles RLS hides most people from each other, so the joined names above come back empty.
  // thread_people returns just the names, to the thread's members.
  const { data: people } = await supabase.rpc("thread_people", { p_thread_id: threadId });
  const names = new Map((people ?? []).map((p) => [p.profile_id, p.full_name]));
  return { thread, messages: messages ?? [], names };
}
