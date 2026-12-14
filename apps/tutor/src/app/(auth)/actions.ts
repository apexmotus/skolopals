"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { api } from "@skolopals/shared/api";
import { createClient } from "@skolopals/shared/supabase/server";

export type AuthState = { error?: string; message?: string; email?: string };

function safeNext(next: FormDataEntryValue | null) {
  const value = typeof next === "string" ? next : "";
  // Only allow same-site relative paths.
  return value.startsWith("/") && !value.startsWith("//") ? value : null;
}

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "the main Skolopals website";

/** The origin this request arrived on, so the emailed reset link comes back to this deployment. */
async function requestOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host) return `${h.get("x-forwarded-proto") ?? "https"}://${host}`;
  return process.env.NEXT_PUBLIC_SITE_URL ?? "";
}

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

export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email address.", email };

  const supabase = await createClient();
  // The emailed link comes back through this app's /auth/confirm, which signs the tutor in just
  // long enough to choose a new password on /reset-password.
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await requestOrigin()}/auth/confirm?next=/reset-password`,
  });
  if (error?.status === 429) return { error: "Too many requests. Wait a minute, then try again.", email };

  // The same answer whether or not the address has an account, so this page can't be used to
  // find out who is registered.
  return {
    message: `If ${email} has a Skolopals account, we've emailed it a link to choose a new password. Check your spam or promotions folder too.`,
    email,
  };
}

export async function resetPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  if (password !== confirm) return { error: "Passwords don’t match." };

  const supabase = await createClient();
  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) {
    return { error: "Your reset link has expired or has already been used. Ask for a new one." };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };

  let roles: string[] = [];
  try {
    roles = (await api.get<{ roles: string[] }>("/people/me")).roles;
  } catch (err) {
    console.error("tutor password reset: /people/me failed", err);
  }
  if (!roles.includes("tutor")) {
    // The password is changed either way; this account just doesn't sign in here.
    await supabase.auth.signOut();
    return { message: `Your password has been changed. Sign in at ${MAIN_SITE}.` };
  }
  redirect("/tutor");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
