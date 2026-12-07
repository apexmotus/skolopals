import { Suspense } from "react";
import { attentionCount } from "@/lib/notifications";
import { NotificationBell } from "./notification-bell";

/** The bell for AppShell, with its first count rendered on the server. */
export async function BellSlot() {
  const count = await attentionCount();
  return (
    <Suspense fallback={<NotificationBell initialCount={count} />}>
      <NotificationBell initialCount={count} />
    </Suspense>
  );
}
