"use server";

import { redirect } from "next/navigation";
import { api } from "@skolopals/shared/api";
import { createClient } from "@skolopals/shared/supabase/server";

export type AuthState = { error?: string; email?: string };

function safeNext(next: FormDataEntryValue | null) {
  const value = typeof next === "string" ? next : "";
  // Only allow same-site relative paths.
  return value.startsWith("/") && !value.startsWith("//") ? value : null;
}

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "the main Skolopals website";

/** Tutors sign in with the email and password of their Skolopals account. */
export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email address and password.", email };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: "That email and password don’t match an account.", email };

  let roles: string[];
  try {
    roles = (await api.get<{ roles: string[] }>("/people/me")).roles;
  } catch (err) {
    console.error("tutor sign-in: /people/me failed", err);
    await supabase.auth.signOut();
    return { error: "We couldn’t sign you in just now. Please try again in a few minutes.", email };
  }
  if (!roles.includes("tutor")) {
    await supabase.auth.signOut();
    return { error: `This sign-in is for tutors. Parents sign in at ${MAIN_SITE}.`, email };
  }

  redirect(safeNext(formData.get("next")) ?? "/tutor");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
