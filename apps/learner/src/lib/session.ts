import "server-only";
import { redirect } from "next/navigation";
import { getSession, type Session } from "@skolopals/shared/auth";

/**
 * The learner app's gate. `requireClientRole` would send anyone else to their client-app home
 * (/parent, /tutor), which doesn't exist here, so a non-learner goes back to sign-in instead;
 * the login action tells them where they belong.
 */
export async function requireLearner(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.roles.includes("learner")) redirect("/login");
  return session;
}
