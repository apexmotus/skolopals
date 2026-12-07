/**
 * Student IDs (`learners.student_number`, e.g. SK26-0042) and the synthetic address a learner's
 * Supabase Auth user carries. The domain has a null MX record and is never mailed; learners never
 * see it. apps/learner maps a typed Student ID to the same address (`packages/shared/src/student-id.ts`)
 * — the two must agree.
 */
export const LEARNER_LOGIN_DOMAIN = 'id.skolopalsedu.co.za';

/** "sk260042", "SK26-0042", " sk26 0042 " → "SK26-0042"; anything else → null. */
export function normaliseStudentId(input: string): string | null {
  const m = /^SK\s*-?\s*(\d{2})\s*-?\s*(\d{4})$/i.exec(input.trim());
  return m ? `SK${m[1]}-${m[2]}` : null;
}

export function learnerLoginEmail(studentNumber: string): string {
  return `${studentNumber.toLowerCase()}@${LEARNER_LOGIN_DOMAIN}`;
}
