/**
 * Which languages a subject may be taught in, by CAPS and the Language in Education Policy:
 *
 *   - A language subject is taught in that language: isiZulu Home Language in isiZulu, English
 *     First Additional Language in English, South African Sign Language in SASL.
 *   - Foundation Phase (Grade R–3) content subjects may be taught in any official language,
 *     the learner's home language being the norm.
 *   - From Grade 4 content subjects are taught in English or Afrikaans: the languages DBE sets
 *     its common assessments and the NSC exams in.
 *
 * `offered` is the list of languages the centre teaches in (`languages.is_instruction_medium`),
 * in display order; the result keeps that order. A subject taught at several grades (a tutor's
 * competency) gets every language any of its grades allows.
 */

export const FOUNDATION_PHASE = "foundation";
/** The languages content subjects are taught and examined in from Grade 4. */
export const SENIOR_CONTENT_MEDIA: readonly string[] = ["english", "afrikaans"];

export function instructionMedia<L extends { code: string }>(
  subject: { code: string; isLanguage: boolean },
  phaseCodes: readonly string[],
  offered: readonly L[],
): L[] {
  if (subject.isLanguage) return offered.filter((l) => l.code === subject.code);
  if (phaseCodes.length === 0 || phaseCodes.includes(FOUNDATION_PHASE)) return [...offered];
  return offered.filter((l) => SENIOR_CONTENT_MEDIA.includes(l.code));
}
