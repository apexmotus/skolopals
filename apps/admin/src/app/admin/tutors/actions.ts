"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@skolopals/shared/supabase/server";
import { requireRole } from "@skolopals/shared/auth";
import { api, ApiError } from "@skolopals/shared/api";
import { isValidEmail, isValidName, normalisePhone } from "@skolopals/shared/validation";

export type TutorState = { error?: string; ok?: string };

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const clean = (m: string) => m.replace(/^.*?:\s*/, "");

/**
 * Adds a tutor the centre already knows (recruiting goes through Tutor applications). Someone
 * without an account is invited: Supabase emails them a link to choose a password, which lands on
 * /complete-registration. Someone who already has one (a parent who also teaches) is added as is.
 */
export async function createTutor(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const firstName = text(formData, "first_name");
  const lastName = text(formData, "last_name");
  const email = text(formData, "email").toLowerCase();
  const rawPhone = text(formData, "phone");
  const phone = rawPhone ? normalisePhone(rawPhone) : "";
  const employment = text(formData, "employment_type");
  const headline = text(formData, "headline");
  const slug = slugify(text(formData, "slug") || `${firstName} ${lastName}`);

  if (!isValidName(firstName) || !isValidName(lastName)) {
    return { error: "Enter their first name and last name, using letters only." };
  }
  if (!isValidEmail(email)) return { error: "Enter a valid email address." };
  if (phone === null) return { error: "Check the mobile number, e.g. 072 123 4567." };
  if (!slug) return { error: "Choose a profile link using letters and numbers." };

  const supabase = await createClient();
  const details = {
    employment_type: employment === "salaried" ? "salaried" : "sessional",
    headline,
  };

  // An existing account (a parent who also teaches) is made a tutor directly.
  let invited = false;
  let profileId: string | null = null;
  const { data: tutorId, error } = await supabase.rpc("create_tutor", {
    p_email: email,
    p_slug: slug,
    p_employment_type: details.employment_type,
    p_headline: headline,
  });
  if (!error && tutorId) {
    const { data: tutor } = await supabase.from("tutors").select("profile_id").eq("id", String(tutorId)).single();
    profileId = tutor?.profile_id ?? null;
  } else if (error?.message.includes("No account exists")) {
    // A new person: the invitation creates the account and the tutor record (make_tutor), with
    // a profile link made from their name; then the details from this form are applied to it.
    try {
      const user = await api.post<{ id: string }>("/people/users", { firstName, lastName, email, role: "tutor" });
      profileId = user.id;
    } catch (err) {
      return { error: err instanceof ApiError ? err.message : "We couldn’t send the invitation. Try again." };
    }
    invited = true;
    const update = text(formData, "slug") ? { ...details, slug } : details;
    const { error: updateError } = await supabase.from("tutors").update(update).eq("profile_id", profileId);
    if (updateError) {
      revalidatePath("/admin/tutors");
      return {
        error: updateError.message.includes("tutors_slug")
          ? `Invitation sent, but that profile link is taken. Change it on ${firstName}’s tutor page.`
          : `Invitation sent, but the details didn’t save: ${clean(updateError.message)}. Change them on ${firstName}’s tutor page.`,
      };
    }
  } else if (error) {
    if (error.message.includes("tutors_slug")) return { error: "That profile link is taken. Choose another." };
    return { error: clean(error.message) };
  }

  if (phone && profileId) await supabase.from("profiles").update({ phone }).eq("id", profileId);

  revalidatePath("/admin/tutors");
  return {
    ok: invited
      ? `Invitation sent to ${email}. ${firstName} chooses a password from the email, then signs in as a tutor.`
      : `${firstName} already had an account and is now a tutor.`,
  };
}

/** "Naledi Dube" → "naledi-dube". */
function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function addCompetency(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const tutorId = text(formData, "tutor_id");
  const subject = text(formData, "subject_code");
  const grade = text(formData, "grade_code");
  const languages = formData.getAll("language_code").map(String).filter(Boolean);
  if (!subject || !grade) return { error: "Choose a subject and a grade." };
  if (languages.length === 0) return { error: "Choose at least one language of instruction." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_tutor_competency", {
    p_tutor_id: tutorId,
    p_subject: subject,
    p_grade: grade,
    p_languages: languages,
  });
  // The composite FK to subject_offerings rejects a subject the centre
  // does not offer at that grade.
  if (error) {
    return {
      error: /subject_offerings|foreign key/i.test(error.message)
        ? "The centre does not offer that subject at that grade."
        : clean(error.message),
    };
  }
  revalidatePath(`/admin/tutors/${tutorId}`);
  return { ok: "Competency saved." };
}

export async function removeCompetency(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const id = text(formData, "competency_id");
  const tutorId = text(formData, "tutor_id");
  const supabase = await createClient();
  const { error } = await supabase.from("tutor_competencies").delete().eq("id", id);
  if (error) {
    return {
      error: /foreign key|violates/i.test(error.message)
        ? "A class relies on this competency. Remove or reassign the class first."
        : clean(error.message),
    };
  }
  revalidatePath(`/admin/tutors/${tutorId}`);
  return { ok: "Competency removed." };
}

export async function setPayRate(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const tutorId = text(formData, "tutor_id");
  const basis = text(formData, "pay_basis");
  const rand = Number(text(formData, "amount_rand"));
  const from = text(formData, "effective_from");
  if (!Number.isFinite(rand) || rand <= 0) return { error: "Enter the amount in Rand." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_tutor_pay_rate", {
    p_tutor_id: tutorId,
    p_pay_basis: basis,
    p_amount_cents: Math.round(rand * 100),
    p_effective_from: from || new Date().toISOString().slice(0, 10),
  });
  if (error) return { error: clean(error.message) };
  revalidatePath(`/admin/tutors/${tutorId}`);
  return { ok: "Pay rate set. Any earlier rate was closed on this date." };
}

export async function setSpokenLanguages(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const tutorId = text(formData, "tutor_id");
  const languages = formData.getAll("language_code").map(String).filter(Boolean);

  const supabase = await createClient();
  await supabase.from("tutor_spoken_languages").delete().eq("tutor_id", tutorId);
  if (languages.length > 0) {
    const { error } = await supabase
      .from("tutor_spoken_languages")
      .insert(languages.map((language_code) => ({ tutor_id: tutorId, language_code })));
    if (error) return { error: clean(error.message) };
  }
  revalidatePath(`/admin/tutors/${tutorId}`);
  return { ok: "Saved." };
}

export async function setTutorStatus(_prev: TutorState, formData: FormData): Promise<TutorState> {
  await requireRole("admin");
  const id = text(formData, "tutor_id");
  const status = text(formData, "status");
  if (!["active", "suspended", "inactive"].includes(status)) return { error: "Unknown status." };
  const supabase = await createClient();
  const { error } = await supabase.from("tutors").update({ status }).eq("id", id);
  if (error) return { error: clean(error.message) };
  revalidatePath("/admin/tutors");
  revalidatePath(`/admin/tutors/${id}`);
  return { ok: `Tutor ${status}.` };
}
