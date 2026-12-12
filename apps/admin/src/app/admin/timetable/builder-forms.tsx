"use client";

import { startTransition, useActionState, useState } from "react";
import { Button, Card, CardTitle, Field, FormMessage, Input, Select, WholeNumberInput } from "@skolopals/ui/ui";
import {
  createClassGroup,
  createRoom,
  createTerm,
  placeLearner,
  regenerateSessions,
  setMeetingLink,
  withdrawPlacement,
  type BuilderState,
} from "./actions";
import { instructionMedia } from "@skolopals/shared/media";

type Option = { code: string; name: string };

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

function Result({ state }: { state: BuilderState }) {
  if (state.error) return <FormMessage>{state.error}</FormMessage>;
  if (state.ok) return <FormMessage tone="success">{state.ok}</FormMessage>;
  return null;
}

export function TermForm() {
  const [state, action, pending] = useActionState<BuilderState, FormData>(createTerm, {});
  return (
    <Card>
      <CardTitle>Add a term</CardTitle>
      <p className="text-[11px] text-muted">
        Enter each term&rsquo;s dates from the school calendar, so the centre&rsquo;s terms match the schools your
        learners attend.
      </p>
      <form action={action} className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Year" htmlFor="year">
            <WholeNumberInput id="year" name="year" maxLength={4} defaultValue="2026" required />
          </Field>
          <Field label="Term" htmlFor="term_number">
            <Select id="term_number" name="term_number" defaultValue="1" required>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  Term {n}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Starts" htmlFor="starts_on">
            <Input id="starts_on" name="starts_on" type="date" required />
          </Field>
          <Field label="Ends" htmlFor="ends_on">
            <Input id="ends_on" name="ends_on" type="date" required />
          </Field>
        </div>
        <Result state={state} />
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Adding…" : "Add term"}
        </Button>
      </form>
    </Card>
  );
}

export function RoomForm() {
  const [state, action, pending] = useActionState<BuilderState, FormData>(createRoom, {});
  return (
    <Card>
      <CardTitle>Add a room</CardTitle>
      <form action={action} className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Name" htmlFor="room_name">
            <Input id="room_name" name="name" placeholder="Main Room" required />
          </Field>
          <Field label="Capacity" htmlFor="capacity">
            <WholeNumberInput id="capacity" name="capacity" maxLength={3} defaultValue="8" required />
          </Field>
        </div>
        <Result state={state} />
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Adding…" : "Add room"}
        </Button>
      </form>
    </Card>
  );
}

export function ClassForm({
  subjects,
  languages,
  grades,
  tutors,
  terms,
  rooms,
}: {
  subjects: (Option & { isLanguage: boolean })[];
  languages: Option[];
  grades: (Option & { phaseCode: string })[];
  tutors: { id: string; full_name: string }[];
  terms: { id: string; label: string }[];
  rooms: { id: string; name: string }[];
}) {
  const [mode, setMode] = useState("in_centre");
  const [subjectCode, setSubjectCode] = useState(subjects[0]?.code ?? "");
  const [gradeCodes, setGradeCodes] = useState<string[]>([]);
  const subject = subjects.find((s) => s.code === subjectCode);
  const phases = grades.filter((g) => gradeCodes.includes(g.code)).map((g) => g.phaseCode);
  // CAPS: a language in itself; Grade R–3 in any language; from Grade 4, English or Afrikaans.
  const allowed = subject ? instructionMedia(subject, phases, languages) : languages;
  // `created` bumps on success and keys the form, so it clears only then. A
  // plain `action={...}` form is reset by React after every submit, which threw
  // away the grades and days on a failed save and left `mode` out of step.
  const [state, action, pending] = useActionState<BuilderState & { created?: number }, FormData>(
    async (prev, formData) => {
      const result = await createClassGroup(prev, formData);
      if (result.ok) {
        setMode("in_centre");
        setGradeCodes([]);
      }
      return { ...result, created: (prev.created ?? 0) + (result.ok ? 1 : 0) };
    },
    {},
  );

  return (
    <Card>
      <CardTitle>Add a class</CardTitle>
      <p className="text-[11px] text-muted">
        The tutor must already be recorded as teaching this subject, in this language, at every grade the
        class covers. Sessions for the whole term are generated when you save.
      </p>
      <form
        key={state.created ?? 0}
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          startTransition(() => action(formData));
        }}
        className="flex flex-col gap-3"
      >
        <Field label="Class name" htmlFor="class_name">
          <Input id="class_name" name="name" placeholder="Grade 7 Mathematics (English)" required />
        </Field>
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Subject" htmlFor="subject_code">
            <Select
              id="subject_code"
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
          <Field label="Taught in" htmlFor="language_code">
            <Select
              key={`${subjectCode}-${phases.join()}`}
              id="language_code"
              name="language_code"
              defaultValue={allowed.some((l) => l.code === "english") ? "english" : allowed[0]?.code}
              required
            >
              {allowed.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Grades covered" htmlFor="grades">
          <div className="flex flex-wrap gap-3 pt-1">
            {grades.map((g) => (
              <label key={g.code} className="flex items-center gap-1.5 text-[12px] text-ink">
                <input
                  type="checkbox"
                  name="grade_code"
                  value={g.code}
                  checked={gradeCodes.includes(g.code)}
                  onChange={(e) =>
                    setGradeCodes((prev) => (e.target.checked ? [...prev, g.code] : prev.filter((c) => c !== g.code)))
                  }
                />
                {g.name}
              </label>
            ))}
          </div>
        </Field>
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Tutor" htmlFor="tutor_id">
            <Select id="tutor_id" name="tutor_id" required>
              {tutors.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Term" htmlFor="term_id">
            <Select id="term_id" name="term_id" required>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="Delivery" htmlFor="delivery_mode">
            <Select
              id="delivery_mode"
              name="delivery_mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="in_centre">At the centre</option>
              <option value="online">Online</option>
              <option value="hybrid">Hybrid</option>
            </Select>
          </Field>
          <Field label="Room" htmlFor="room_id">
            <Select id="room_id" name="room_id" disabled={mode === "online"}>
              <option value="">{mode === "online" ? "Not needed" : "Choose a room"}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Capacity" htmlFor="class_capacity">
            <WholeNumberInput id="class_capacity" name="capacity" maxLength={3} defaultValue="6" required />
          </Field>
        </div>
        {mode !== "in_centre" ? (
          <Field label="Meeting link (Zoom, Teams, Google Meet or any platform)" htmlFor="meeting_url">
            <Input
              id="meeting_url"
              name="meeting_url"
              type="url"
              inputMode="url"
              placeholder="https://zoom.us/j/123456789"
            />
          </Field>
        ) : null}
        <Field label="Meets on" htmlFor="days">
          <div className="flex flex-wrap gap-3 pt-1">
            {DAYS.map((d) => (
              <label key={d.value} className="flex items-center gap-1.5 text-[12px] text-ink">
                <input type="checkbox" name="day_of_week" value={d.value} />
                {d.label}
              </label>
            ))}
          </div>
        </Field>
        <div className="flex flex-col gap-3 md:flex-row">
          <Field label="From" htmlFor="starts_at_time">
            <Input id="starts_at_time" name="starts_at_time" type="time" defaultValue="15:00" required />
          </Field>
          <Field label="To" htmlFor="ends_at_time">
            <Input id="ends_at_time" name="ends_at_time" type="time" defaultValue="16:00" required />
          </Field>
        </div>
        <Result state={state} />
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Creating…" : "Create class and generate sessions"}
        </Button>
      </form>
    </Card>
  );
}

export function MeetingLinkForm({
  classGroupId,
  currentUrl,
}: {
  classGroupId: string;
  currentUrl: string | null;
}) {
  const [state, action, pending] = useActionState<BuilderState, FormData>(setMeetingLink, {});
  return (
    <form action={action} className="flex flex-col gap-2 md:flex-row md:items-center">
      <input type="hidden" name="class_group_id" value={classGroupId} />
      <Input
        aria-label="Meeting link"
        name="meeting_url"
        type="url"
        inputMode="url"
        defaultValue={currentUrl ?? ""}
        placeholder="Paste a Zoom, Teams or Google Meet link"
        className="md:max-w-md"
      />
      <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
        {pending ? "Saving…" : currentUrl ? "Update link" : "Save link"}
      </Button>
      {state.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
      {state.ok ? <span className="text-[11px] text-success">{state.ok}</span> : null}
    </form>
  );
}

export function RegenerateButton({ classGroupId }: { classGroupId: string }) {
  const [state, action, pending] = useActionState<BuilderState, FormData>(regenerateSessions, {});
  return (
    <form action={action} className="flex items-center gap-3">
      <input type="hidden" name="class_group_id" value={classGroupId} />
      <Button variant="bare"
        type="submit"
        disabled={pending}
        className="text-[12px] text-accent underline-offset-2 hover:underline"
      >
        {pending ? "Generating…" : "Regenerate sessions"}
      </Button>
      {state.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
      {state.ok ? <span className="text-[11px] text-success">{state.ok}</span> : null}
    </form>
  );
}

type PlacementLearner = { id: string; name: string; grade: string };

function RemovePlacement({ placementId, name }: { placementId: string; name: string }) {
  const [state, action, pending] = useActionState<BuilderState, FormData>(withdrawPlacement, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="placement_id" value={placementId} />
      <Button
        variant="bare"
        type="submit"
        disabled={pending}
        aria-label={`Remove ${name} from this class`}
        className="text-[11px] text-danger underline-offset-2 hover:underline"
      >
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
    </form>
  );
}

/** Who is in a class, and a picker to add more. Learners in the class's grades are listed first. */
export function PlacementPanel({
  classGroupId,
  capacity,
  placed,
  candidates,
  classGrades,
}: {
  classGroupId: string;
  capacity: number;
  placed: (PlacementLearner & { placementId: string })[];
  candidates: (PlacementLearner & { gradeCode: string })[];
  classGrades: string[];
}) {
  const [state, action, pending] = useActionState<BuilderState, FormData>(placeLearner, {});
  const full = placed.length >= capacity;
  const inGrade = candidates.filter((c) => classGrades.includes(c.gradeCode));
  const otherGrades = candidates.filter((c) => !classGrades.includes(c.gradeCode));
  const option = (c: PlacementLearner) => (
    <option key={c.id} value={c.id}>
      {c.name} · {c.grade}
    </option>
  );

  return (
    <div className="flex flex-col gap-2 rounded-[8px] bg-canvas p-3">
      <p className="text-[12px] font-semibold text-ink">
        Learners · {placed.length} of {capacity} places taken
      </p>
      {placed.length === 0 ? (
        <p className="text-[12px] text-muted">Nobody is placed in this class yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {placed.map((p) => (
            <li key={p.placementId} className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink">
              <span>
                {p.name} <span className="text-muted">· {p.grade}</span>
              </span>
              <RemovePlacement placementId={p.placementId} name={p.name} />
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="text-[11px] text-muted">This class is full. Raise its capacity or remove a learner to add someone.</p>
      ) : candidates.length === 0 ? (
        <p className="text-[11px] text-muted">
          No other learners have an active enrolment. Approve enrolments in the Enrolment queue first.
        </p>
      ) : (
        <form action={action} className="flex flex-col gap-2 md:flex-row md:items-center">
          <input type="hidden" name="class_group_id" value={classGroupId} />
          <Select aria-label="Learner to add" name="learner_id" defaultValue="" className="md:max-w-sm" required>
            <option value="" disabled>
              Choose a learner
            </option>
            {inGrade.length > 0 ? <optgroup label="In this class's grades">{inGrade.map(option)}</optgroup> : null}
            {otherGrades.length > 0 ? <optgroup label="Other grades">{otherGrades.map(option)}</optgroup> : null}
          </Select>
          <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>
            {pending ? "Adding…" : "Add learner"}
          </Button>
          {state.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
          {state.ok ? <span className="text-[11px] text-success">{state.ok}</span> : null}
        </form>
      )}
    </div>
  );
}
