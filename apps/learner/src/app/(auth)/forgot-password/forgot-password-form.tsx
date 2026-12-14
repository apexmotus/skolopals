"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Field, FormMessage, Input, PageHeading } from "@skolopals/ui/ui";
import { requestPasswordHelp, type AuthState } from "../actions";

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(requestPasswordHelp, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <PageHeading
        title="Forgot your password?"
        description="Enter your Student ID. We’ll let your parent know, and they can set a new password for you."
      />
      <Field label="Student ID" htmlFor="identifier" hint="On your login card, like SK26-0042.">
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
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
      {state.message ? <FormMessage tone="success">{state.message}</FormMessage> : null}
      <Button type="submit" className="w-fit" disabled={pending || Boolean(state.message)}>
        {pending ? "Sending…" : "Tell my parent"}
      </Button>
      <p className="text-center text-[12px] text-muted">
        Remembered it?{" "}
        <Link href="/login" className="text-accent underline-offset-2 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
