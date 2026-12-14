"use server";

import { redirect } from "next/navigation";
import { api, ApiError } from "@skolopals/shared/api";
import { createClient } from "@skolopals/shared/supabase/server";
import { normaliseStudentId, signInEmailFor } from "@skolopals/shared/student-id";

export type AuthState = { error?: string; message?: string; identifier?: string };

function safeNext(next: FormDataEntryValue | null) {
  const value = typeof next === "string" ? next : "";
  // Only allow same-site relative paths.
  return value.startsWith("/") && !value.startsWith("//") ? value : null;
}

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "the main Skolopals website";

/** Student ID (SK26-0042) or email, and the password their parent chose. */
export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!identifier || !password) return { error: "Enter your Student ID and password.", identifier };

  const email = signInEmailFor(identifier);
  if (!email) return { error: "Your Student ID looks like SK26-0042. Check it and try again.", identifier };

  // 5 tries per Student ID per 15 minutes, counted by the API before the password is checked.
  // Any other failure lets the sign-in through: Supabase Auth still rate-limits password checks,
  // and a counter that can't be reached shouldn't lock every learner out.
  try {
    await api.post("/learner-sign-in/attempts", { identifier });
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) return { error: error.message, identifier };
    console.error("learner sign-in: attempt counter unavailable", error);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    // The same answer for an unknown ID, a wrong password and a switched-off login (SPEC §6.2).
    return {
      error: "That Student ID and password don’t match. If you’ve forgotten your password, ask your parent to set a new one.",
      identifier,
    };
  }

  let me: { roles: string[] };
  try {
    me = await api.get<{ roles: string[] }>("/people/me");
  } catch (error) {
    console.error("learner sign-in: /people/me failed", error);
    await supabase.auth.signOut();
    return { error: "We couldn’t sign you in just now. Please try again in a few minutes.", identifier };
  }
  if (!me.roles.includes("learner")) {
    await supabase.auth.signOut();
    return { error: `This sign-in is for learners. Parents and tutors sign in at ${MAIN_SITE}.`, identifier };
  }

  redirect(safeNext(formData.get("next")) ?? "/learner");
}

/**
 * "Forgot password?": a learner's login address is never mailed, so the API tells their parents
 * (in-app and by email) to set a new one. The same answer for any Student ID.
 */
export async function requestPasswordHelp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  const studentId = normaliseStudentId(identifier);
  if (!studentId) return { error: "Your Student ID looks like SK26-0042. Check it and try again.", identifier };

  try {
    await api.post("/learner-sign-in/password-help", { identifier: studentId });
  } catch (error) {
    console.error("learner password help failed", error);
    return { error: "We couldn’t send that just now. Please try again in a few minutes, or ask your parent.", identifier };
  }
  return {
    message:
      "We’ve let your parent know. They can set a new password from their Skolopals account, then tell you what it is.",
    identifier: studentId,
  };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
