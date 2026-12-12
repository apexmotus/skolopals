import { AppShell } from "@skolopals/ui/app-shell";
import { requireTutor } from "@/lib/session";
import { signOut } from "@/app/(auth)/actions";
import { BellSlot } from "@/components/notifications/bell-slot";

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "";

export default async function TutorLayout({ children }: LayoutProps<"/tutor">) {
  const { profile } = await requireTutor();
  return (
    <AppShell
      profile={profile}
      role="tutor"
      subtitle="Tutor"
      signOutAction={signOut}
      helpHref={`${MAIN_SITE}/contact`}
      notifications={<BellSlot portal="tutor" />}
    >
      {children}
    </AppShell>
  );
}
