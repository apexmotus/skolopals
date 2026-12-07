/**
 * Student IDs (`learners.student_number`, e.g. SK26-0042) and the synthetic address a learner's
 * Supabase Auth user carries. The domain has a null MX record and is never mailed; learners never
 * see it. Must match `api/src/modules/learner-logins/student-id.ts`, which creates the accounts.
 */
export const LEARNER_LOGIN_DOMAIN = "id.skolopalsedu.co.za";

/** "sk260042", "SK26-0042", " sk26 0042 " → "SK26-0042"; anything else → null. */
export function normaliseStudentId(input: string): string | null {
  const m = /^SK\s*-?\s*(\d{2})\s*-?\s*(\d{4})$/i.exec(input.trim());
  return m ? `SK${m[1]}-${m[2]}` : null;
}

export function learnerLoginEmail(studentNumber: string): string {
  return `${studentNumber.toLowerCase()}@${LEARNER_LOGIN_DOMAIN}`;
}

/** What a learner typed on the sign-in form, as the email Supabase Auth knows them by. */
export function signInEmailFor(identifier: string): string | null {
  const value = identifier.trim();
  if (value.includes("@")) return value.toLowerCase();
  const id = normaliseStudentId(value);
  return id ? learnerLoginEmail(id) : null;
}
