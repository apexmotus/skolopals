"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input, PageHeading } from "@skolopals/ui/ui";
import { login, type AuthState } from "../actions";

const MAIN_SITE = process.env.NEXT_PUBLIC_CLIENT_SITE_URL ?? "";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(login, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <PageHeading title="Tutor sign in" description="Your classes, registers, learners and reports." />
      <input type="hidden" name="next" value={next} />
      <Field label="Email address" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" defaultValue={state.email} required />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" placeholder="••••••••" required />
      </Field>
      {/* Resets and invitations are emailed from the main site and finish there. */}
      <a href={`${MAIN_SITE}/forgot-password`} className="-mt-2 w-fit text-[12px] text-accent underline-offset-2 hover:underline">
        Forgot password?
      </a>
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
