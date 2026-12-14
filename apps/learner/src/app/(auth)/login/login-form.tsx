"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Field, FormMessage, Input, PageHeading } from "@skolopals/ui/ui";
import { login, type AuthState } from "../actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(login, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <PageHeading title="Learner sign in" description="Your classes, your reports and your resources." />
      <input type="hidden" name="next" value={next} />
      <Field label="Student ID" htmlFor="identifier" hint="On your login card, like SK26-0042. You can use your email instead if you have one.">
        <Input
          id="identifier"
          name="identifier"
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="SK26-0042"
          defaultValue={state.identifier}
          required
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" placeholder="••••••••" required />
      </Field>
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
      <Button type="submit" className="w-fit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <Link href="/forgot-password" className="w-fit text-[12px] text-accent underline-offset-2 hover:underline">
        Forgot password?
      </Link>
    </form>
  );
}
