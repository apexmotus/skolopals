import { AppShell } from "@skolopals/ui/app-shell";
import { signOut } from "@/app/(auth)/actions";
import { BellSlot } from "@/components/notifications/bell-slot";
import { requireLearner } from "@/lib/session";

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "";

export default async function LearnerLayout({ children }: LayoutProps<"/learner">) {
  const { profile } = await requireLearner();
  return (
    <AppShell
      profile={profile}
      role="learner"
      subtitle="Learner"
      signOutAction={signOut}
      helpHref={`${MAIN_SITE}/contact`}
      notifications={<BellSlot />}
    >
      {children}
    </AppShell>
  );
}
