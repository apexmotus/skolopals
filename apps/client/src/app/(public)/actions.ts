"use server";

import { createClient } from "@skolopals/shared/supabase/server";
import { isValidEmail, isValidName, normalisePhone } from "@skolopals/shared/validation";

export type FormState = { error?: string; ok?: boolean; values?: Record<string, string> };

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

const SOURCES = ["website", "whatsapp", "facebook", "walk_in", "phone", "referral", "flyer", "other"] as const;

export async function sendEnquiry(_prev: FormState, formData: FormData): Promise<FormState> {
  const firstName = text(formData, "first_name");
  const lastName = text(formData, "last_name");
  const values = {
    full_name: `${firstName} ${lastName}`.trim(),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    topic: text(formData, "topic"),
    message: text(formData, "message"),
  };
  const source = text(formData, "source");

  // Many parents reach the centre by WhatsApp or a flyer and may not have
  // an email address, so a phone number is an acceptable alternative.
  // The form re-fills first/last name from these on an error.
  const echo = { ...values, first_name: firstName, last_name: lastName };
  if (!isValidName(firstName) || !isValidName(lastName)) {
    return { error: "Add your first and last name, using letters only.", values: echo };
  }
  if (!values.message) return { error: "Tell us what your message is about.", values: echo };
  if (values.email && !isValidEmail(values.email)) {
    return { error: "Check your email address, e.g. thandi@example.com.", values: echo };
  }
  const phone = values.phone ? normalisePhone(values.phone) : "";
  if (phone === null) return { error: "Check your phone number, e.g. 072 123 4567.", values: echo };
  if (!values.email && !phone) {
    return { error: "Give us a phone number or an email address, so we can reply.", values: echo };
  }
  values.phone = phone;

  const supabase = await createClient();
  const { error } = await supabase.from("contact_enquiries").insert({
    ...values,
    source: (SOURCES as readonly string[]).includes(source) ? source : "website",
  });
  if (error) return { error: "We couldn’t send your message. Please try again.", values: echo };
  return { ok: true };
}
