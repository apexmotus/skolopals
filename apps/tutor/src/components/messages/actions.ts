"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@skolopals/shared/supabase/server";
import { requireUser } from "@skolopals/shared/auth";

export type MessageState = { error?: string; ok?: boolean };

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const clean = (m: string) => m.replace(/^.*?:\s*/, "");

export async function replyToThread(_prev: MessageState, formData: FormData): Promise<MessageState> {
  const { profile } = await requireUser();
  const threadId = text(formData, "thread_id");
  const body = text(formData, "body");
  if (!body) return { error: "Write a message first." };

  const supabase = await createClient();
  // RLS allows this only if the sender is already a participant.
  const { error } = await supabase
    .from("messages")
    .insert({ thread_id: threadId, sender_id: profile.id, body });
  if (error) return { error: clean(error.message) };

  revalidatePath("/tutor/messages");
  return { ok: true };
}

export async function markRead(threadId: string) {
  await requireUser();
  const supabase = await createClient();
  await supabase.rpc("mark_thread_read", { p_thread_id: threadId });
}
