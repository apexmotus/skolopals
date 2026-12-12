"use client";

import { useActionState, useState } from "react";
import { instructionMedia } from "@skolopals/shared/media";
import { AmountInput, Button, Field, FieldRow, FormMessage, Input, NameInput, PhoneInput, Select } from "@skolopals/ui/ui";
import { Dialog } from "@skolopals/ui/dialog";
import {
  addCompetency,
  createTutor,
  removeCompetency,
  setPayRate,
  setSpokenLanguages,
  setTutorStatus,
  type TutorState,
} from "./actions";

type Option = { code: string; name: string };

function Result({ state }: { state: TutorState }) {
  if (state.error) return <FormMessage>{state.error}</FormMessage>;
  if (state.ok) return <FormMessage tone="success">{state.ok}</FormMessage>;
  return null;
}

/** "Add a tutor" button and the dialog it opens. */
export function CreateTutorForm() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" className="w-fit" onClick={() => setOpen(true)}>
        Add a tutor
      </Button>
      {/* Mounted only while open, so each opening starts with an empty form. */}
      {open ? <CreateTutorDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CreateTutorDialog({ onClose }: { onClose: () => void }) {
  const [state, action, pending] = useActionState<TutorState, FormData>(createTutor, {});
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add a tutor"
      description="For someone the centre already knows. To recruit, open applications under Tutor applications."
      footer={
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            {state.ok ? "Done" : "Cancel"}
          </Button>
          {state.ok ? null : (
            <Button type="submit" form="create-tutor" disabled={pending}>
              {pending ? "Adding…" : "Add tutor"}
            </Button>
          )}
        </div>
      }
    >
      {state.ok ? (
        <FormMessage tone="success">{state.ok}</FormMessage>
      ) : (
        <form id="create-tutor" action={action} className="flex flex-col gap-4">
          <FieldRow>
            <Field label="First name" htmlFor="tutor_first_name">
              <NameInput id="tutor_first_name" name="first_name" placeholder="Naledi" required />
            </Field>
            <Field label="Last name" htmlFor="tutor_last_name">
              <NameInput id="tutor_last_name" name="last_name" placeholder="Dube" required />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field label="Email" htmlFor="tutor_email">
              <Input id="tutor_email" name="email" type="email" maxLength={254} placeholder="naledi@example.com" required />
            </Field>
            <Field label="Mobile number (optional)" htmlFor="tutor_phone">
              <PhoneInput id="tutor_phone" name="phone" />
            </Field>
          </FieldRow>
          <p className="-mt-1 text-[12px] text-muted">
            We email them a link to choose a password. If they already have a Skolopals account, they’re added
            straight away.
          </p>
          <FieldRow>
            <Field label="Employment" htmlFor="tutor_employment">
              <Select id="tutor_employment" name="employment_type" defaultValue="sessional">
                <option value="sessional">Sessional</option>
                <option value="salaried">Salaried</option>
              </Select>
            </Field>
            <Field label="Profile link (optional)" htmlFor="tutor_slug">
              <Input id="tutor_slug" name="slug" pattern={"[a-z0-9\\-]+"} maxLength={60} placeholder="Made from their name" />
            </Field>
          </FieldRow>
          <Field label="Headline (optional)" htmlFor="tutor_headline" hint="Shown on their public profile.">
            <Input id="tutor_headline" name="headline" maxLength={120} placeholder="Mathematics and English, Grades 4–9" />
          </Field>
          {state.error ? <FormMessage>{state.error}</FormMessage> : null}
        </form>
      )}
      <p className="pt-4 text-[12px] text-muted">
        Next, open their page to add what they teach. They can’t be given a class until you do.
      </p>
    </Dialog>
  );
}

export function CompetencyForm({
  tutorId,
  subjects,
  grades,
  languages,
}: {
  tutorId: string;
  subjects: (Option & { isLanguage: boolean })[];
  grades: (Option & { phaseCode: string })[];
  languages: Option[];
}) {
  const [state, action, pending] = useActionState<TutorState, FormData>(addCompetency, {});
  const [subjectCode, setSubjectCode] = useState(subjects[0]?.code ?? "");
  const [gradeCode, setGradeCode] = useState(grades[0]?.code ?? "");
  const subject = subjects.find((s) => s.code === subjectCode);
  const phase = grades.find((g) => g.code === gradeCode)?.phaseCode;
  // CAPS: a language in itself; Grade R–3 in any language; from Grade 4, English or Afrikaans.
  const allowed = subject ? instructionMedia(subject, phase ? [phase] : [], languages) : languages;
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="tutor_id" value={tutorId} />
      <p className="text-[12px] font-bold text-ink">Add what they teach</p>
      <p className="text-[11px] text-muted">
        Subject, grade and the language it is taught in — together. A tutor who teaches Mathematics in
        English and Physical Sciences in Afrikaans does not teach Mathematics in Afrikaans.
      </p>
      <div className="flex flex-col gap-3 md:flex-row">
        <Field label="Subject" htmlFor={`subj-${tutorId}`}>
          <Select
            id={`subj-${tutorId}`}
            name="subject_code"
            value={subjectCode}
            onChange={(e) => setSubjectCode(e.target.value)}
            required
          >
            {subjects.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Grade" htmlFor={`grade-${tutorId}`}>
          <Select
            id={`grade-${tutorId}`}
            name="grade_code"
            value={gradeCode}
            onChange={(e) => setGradeCode(e.target.value)}
            required
          >
            {grades.map((g) => (
              <option key={g.code} value={g.code}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Taught in" htmlFor={`langs-${tutorId}`}>
        <div key={`${subjectCode}-${phase}`} className="flex flex-wrap gap-3 pt-1">
          {allowed.map((l) => (
            <label key={l.code} className="flex items-center gap-1.5 text-[12px] text-ink">
              <input
                type="checkbox"
                name="language_code"
                value={l.code}
                defaultChecked={allowed.length === 1 || l.code === "english"}
              />
              {l.name}
            </label>
          ))}
        </div>
      </Field>
      <Result state={state} />
      <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : "Add competency"}
      </Button>
    </form>
  );
}

export function RemoveCompetencyButton({ tutorId, competencyId }: { tutorId: string; competencyId: string }) {
  const [state, action, pending] = useActionState<TutorState, FormData>(removeCompetency, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="tutor_id" value={tutorId} />
      <input type="hidden" name="competency_id" value={competencyId} />
      <Button variant="bare" type="submit" disabled={pending} className="text-[11px] text-muted hover:text-danger hover:underline">
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
    </form>
  );
}

export function PayRateForm({ tutorId, today }: { tutorId: string; today: string }) {
  const [state, action, pending] = useActionState<TutorState, FormData>(setPayRate, {});
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="tutor_id" value={tutorId} />
      <p className="text-[12px] font-bold text-ink">Set a pay rate</p>
      <div className="flex flex-col gap-3 md:flex-row">
        <Field label="Basis" htmlFor={`basis-${tutorId}`}>
          <Select id={`basis-${tutorId}`} name="pay_basis" defaultValue="per_hour">
            <option value="per_hour">Per hour</option>
            <option value="per_session">Per session</option>
            <option value="monthly_salary">Monthly salary</option>
          </Select>
        </Field>
        <Field label="Amount in Rand" htmlFor={`amt-${tutorId}`}>
          <AmountInput id={`amt-${tutorId}`} name="amount_rand" placeholder="120" required />
        </Field>
        <Field label="From" htmlFor={`from-${tutorId}`}>
          <Input id={`from-${tutorId}`} name="effective_from" type="date" defaultValue={today} />
        </Field>
      </div>
      <Result state={state} />
      <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : "Set rate"}
      </Button>
    </form>
  );
}

export function SpokenLanguagesForm({
  tutorId,
  languages,
  selected,
}: {
  tutorId: string;
  languages: Option[];
  selected: string[];
}) {
  const [state, action, pending] = useActionState<TutorState, FormData>(setSpokenLanguages, {});
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="tutor_id" value={tutorId} />
      <p className="text-[12px] font-bold text-ink">Languages they speak</p>
      <p className="text-[11px] text-muted">For parent meetings and messages — separate from what they teach in.</p>
      <div className="flex flex-wrap gap-3">
        {languages.map((l) => (
          <label key={l.code} className="flex items-center gap-1.5 text-[12px] text-ink">
            <input
              type="checkbox"
              name="language_code"
              value={l.code}
              defaultChecked={selected.includes(l.code)}
            />
            {l.name}
          </label>
        ))}
      </div>
      <Result state={state} />
      <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : "Save languages"}
      </Button>
    </form>
  );
}

export function StatusForm({ tutorId, status }: { tutorId: string; status: string }) {
  const [state, action, pending] = useActionState<TutorState, FormData>(setTutorStatus, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
      <input type="hidden" name="tutor_id" value={tutorId} />
      <Field label="Status" htmlFor={`status-${tutorId}`}>
        <Select id={`status-${tutorId}`} name="status" defaultValue={status}>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Update"}
      </Button>
      <Result state={state} />
    </form>
  );
}
