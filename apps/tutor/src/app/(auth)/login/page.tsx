import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, confirm } = await searchParams;
  // /auth/confirm sends tutors here when an emailed reset link fails.
  const notice = confirm === "failed" ? "That link has expired or has already been used. Ask for a new one below." : "";
  return <LoginForm next={typeof next === "string" ? next : ""} notice={notice} />;
}
