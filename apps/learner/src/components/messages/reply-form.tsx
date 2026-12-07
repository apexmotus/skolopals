"use client";

import { useActionState } from "react";
import { Button, FormMessage, Textarea } from "@skolopals/ui/ui";
import { replyToThread, type MessageState } from "./actions";

/** Learners reply to conversations their tutor or the centre started; they don't start new ones. */
export function ReplyForm({ threadId }: { threadId: string }) {
  const [state, action, pending] = useActionState<MessageState, FormData>(replyToThread, {});
  return (
    <form action={action} className="flex flex-col gap-2 border-t border-line pt-3">
      <input type="hidden" name="thread_id" value={threadId} />
      <Textarea name="body" rows={2} placeholder="Reply…" required />
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
      <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
        {pending ? "Sending…" : "Reply"}
      </Button>
    </form>
  );
}
