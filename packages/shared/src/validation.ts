/**
 * Field rules shared by forms (the `pattern` attributes, so the browser stops bad input before
 * it is sent) and server actions (the checks that count). Keep each pair in step: a pattern the
 * browser accepts must pass the matching server check.
 */

// South African phone numbers ------------------------------------------------
// A trunk 0 (or +27 / 27) and nine digits. The first digit after the trunk is 1–8: 0 and 9
// aren't allocated to subscribers. Spaces, dashes and brackets are allowed while typing.

/** For `<input pattern>`. Anchored by the browser; evaluated with the `v` flag. */
export const PHONE_PATTERN = "(\\+27|27|0)[ \\-]?[1-8][0-9]([ \\-]?[0-9]){7}";
export const PHONE_HINT = "A South African number, e.g. 082 123 4567";

/** "0821234567", "+27 82 123 4567", "27-82-123-4567" → "082 123 4567"; anything else → null. */
export function normalisePhone(input: string): string | null {
  const m = /^(?:\+27|27|0)([1-8]\d)(\d{3})(\d{4})$/.exec(input.replace(/[\s()-]/g, ""));
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : null;
}

/** For numbers that may be foreign (WhatsApp, referees): SA format, or + country code and 7–14 digits. */
export const ANY_PHONE_PATTERN = `${PHONE_PATTERN}|\\+[1-9][0-9 \\-]{7,18}`;
export const ANY_PHONE_HINT = "A South African number, or + and the country code for one abroad";

/** A South African number as `normalisePhone` gives it; a foreign one as "+447700900123"; else null. */
export function normaliseAnyPhone(input: string): string | null {
  const local = normalisePhone(input);
  if (local) return local;
  const compact = input.replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null;
}

// Names ----------------------------------------------------------------------
// Letters in any script, with the marks, apostrophes, hyphens, dots and spaces real names use
// (Nomvula, O’Brien, Janse van Rensburg, Ntšhepiso). No digits or other symbols.

export const NAME_PATTERN = "\\p{L}[\\p{L}\\p{M}'’ .\\-]*";
export const NAME_HINT = "Letters only, plus spaces, hyphens and apostrophes";
export const NAME_MAX = 80;

export function isValidName(input: string): boolean {
  const value = input.trim();
  return value.length > 0 && value.length <= NAME_MAX && /^\p{L}[\p{L}\p{M}'’ .-]*$/u.test(value);
}

// Email ----------------------------------------------------------------------

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.trim()) && input.trim().length <= 254;
}

// South African ID numbers -----------------------------------------------------
// YYMMDD SSSS C A Z: a real date of birth, citizenship 0 or 1, and a Luhn check digit.

export const ID_NUMBER_PATTERN = "[0-9]{13}";
export const ID_LAST4_PATTERN = "[0-9]{4}";

export function isValidSaIdNumber(input: string): boolean {
  const id = input.replace(/\s/g, "");
  if (!/^\d{13}$/.test(id)) return false;
  const month = Number(id.slice(2, 4));
  const day = Number(id.slice(4, 6));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (id[10] !== "0" && id[10] !== "1") return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let digit = Number(id[12 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

// Dates of birth -------------------------------------------------------------

/** Whole years between an ISO date of birth and `on` (today by default); null if not a date. */
export function ageOn(dateOfBirth: string, on: Date = new Date()): number | null {
  const dob = new Date(`${dateOfBirth}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || Number.isNaN(dob.getTime())) return null;
  let age = on.getFullYear() - dob.getFullYear();
  const birthdayPassed =
    on.getMonth() > dob.getMonth() || (on.getMonth() === dob.getMonth() && on.getDate() >= dob.getDate());
  if (!birthdayPassed) age -= 1;
  return age;
}

/** Learners at the centre are Grade R to Grade 12. */
export const LEARNER_AGE = { min: 4, max: 21 } as const;

/** For `<input type="date" min max>`: the birth dates a learner's age allows, as of today. */
export function learnerBirthDateRange(today: Date = new Date()): { min: string; max: string } {
  const shift = (years: number) => {
    const d = new Date(today);
    d.setFullYear(d.getFullYear() - years);
    return d.toISOString().slice(0, 10);
  };
  return { min: shift(LEARNER_AGE.max + 1), max: shift(LEARNER_AGE.min) };
}
