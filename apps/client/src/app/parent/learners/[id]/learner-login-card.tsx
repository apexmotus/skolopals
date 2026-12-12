"use client";

import { useActionState, useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, CardTitle, DetailRow, Field, FieldRow, FormMessage, Input } from "@skolopals/ui/ui";
import { dateTime } from "@skolopals/shared/format";
import {
  disableLearnerLogin,
  setLearnerPassword,
  type LearnerLogin,
  type LearnerLoginState,
} from "../actions";

const STATUS: Record<LearnerLogin["status"], { label: string; tone: "success" | "neutral" | "warning" }> = {
  active: { label: "On", tone: "success" },
  disabled: { label: "Off", tone: "warning" },
  none: { label: "Not set up", tone: "neutral" },
};

/**
 * The learner's Student ID and their own login (SPEC-2026-11-enrolment-payments-ux §6.2, D10). The
 * parent chooses the password; nobody else ever sees it. From Grade 4 a login is suggested; for
 * younger children it stays tucked away until the parent asks for it.
 */
export function LearnerLoginCard({ login, learnerSite }: { login: LearnerLogin; learnerSite: string }) {
  const name = login.fullName.split(" ")[0] ?? login.fullName;
  const [state, action, pending] = useActionState<LearnerLoginState, FormData>(setLearnerPassword, {});
  const [offState, setOffState] = useState<LearnerLoginState>({});
  const [switching, startSwitch] = useTransition();
  // Grade R–3 with no login: the form opens only when the parent asks for it.
  const [open, setOpen] = useState(login.status !== "none" || login.loginEnabledByDefault);

  if (!login.studentNumber) {
    return (
      <Card>
        <CardTitle>Learner login</CardTitle>
        <p className="text-[13px] leading-[1.6] text-muted">
          {name} gets a Student ID once their registration payment is confirmed. You can then set up their own login.
        </p>
      </Card>
    );
  }

  const status = STATUS[login.status];
  const firstTime = login.status === "none";

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Learner login</CardTitle>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <DetailRow label="Student ID" value={<span className="font-semibold tracking-wide">{login.studentNumber}</span>} />
      <DetailRow label="Signs in at" value={learnerSite.replace(/^https?:\/\//, "")} />
      {login.lastSignInAt ? <DetailRow label="Last signed in" value={dateTime(login.lastSignInAt)} /> : null}

      {firstTime ? (
        <p className="text-[13px] leading-[1.6] text-muted">
          {login.loginEnabledByDefault
            ? `Choose a password so ${name} can see their timetable, reports and resources and join online classes.`
            : `${name} doesn’t need a login yet. You can create one if you’d like them to see their timetable and resources.`}
        </p>
      ) : login.status === "disabled" ? (
        <p className="text-[13px] leading-[1.6] text-muted">
          The login is off. Set a new password to switch it back on.
        </p>
      ) : null}

      {open ? (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="learner_id" value={login.learnerId} />
          <FieldRow>
            <Field label={firstTime ? `Password for ${name}` : "New password"} htmlFor="learner_password">
              <Input id="learner_password" name="password" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
            <Field label="Type it again" htmlFor="learner_password_confirm">
              <Input id="learner_password_confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
          </FieldRow>
          {/* Under both fields rather than as one field's hint, which would push its input out of line. */}
          <p className="-mt-1 text-[12px] text-muted">At least 8 characters.</p>
          {state.error ? <FormMessage>{state.error}</FormMessage> : null}
          {state.ok ? <FormMessage tone="success">{state.ok}</FormMessage> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : firstTime ? `Create ${name}’s login` : login.status === "disabled" ? "Switch on with this password" : "Set new password"}
            </Button>
            {login.status === "active" ? (
              <Button
                type="button"
                variant="secondary"
                disabled={switching}
                onClick={() => startSwitch(async () => setOffState(await disableLearnerLogin(login.learnerId)))}
              >
                {switching ? "Switching off…" : "Switch login off"}
              </Button>
            ) : null}
          </div>
          {offState.error ? <FormMessage>{offState.error}</FormMessage> : null}
        </form>
      ) : (
        <Button type="button" variant="secondary" className="w-fit" onClick={() => setOpen(true)}>
          Create a login for {name}
        </Button>
      )}

      {login.status === "active" ? (
        <ButtonLink href={`/parent/learners/${login.learnerId}/login-card`} variant="secondary" className="w-fit">
          Print login card
        </ButtonLink>
      ) : null}
    </Card>
  );
}
