"use server";

import { redirect } from "next/navigation";
import { api, ApiError } from "@skolopals/shared/api";
import { getSession } from "@skolopals/shared/auth";
import { LEARNER_AGE, ageOn, isValidName, normalisePhone } from "@skolopals/shared/validation";
import { instructionMedia } from "@skolopals/shared/media";
import { getGrades, getLanguages, getSubjects } from "@skolopals/shared/reference";
import { POLICY_VERSION } from "@/lib/consent";

export type EnrolState = { error?: string; values?: Record<string, string> };

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const joinName = (first: string, last: string) => [first, last].filter(Boolean).join(" ");

export async function submitEnrolment(_prev: EnrolState, formData: FormData): Promise<EnrolState> {
  const session = await getSession();
  if (!session) redirect("/login?next=/enrol");
  if (!session.roles.includes("parent")) {
    return { error: "Only a parent or guardian can enrol a learner." };
  }

  const values = {
    package_code: text(formData, "package_code"),
    first_name: text(formData, "first_name"),
    last_name: text(formData, "last_name"),
    date_of_birth: text(formData, "date_of_birth"),
    grade_code: text(formData, "grade_code"),
    school_name: text(formData, "school_name"),
    home_language_code: text(formData, "home_language_code"),
    relationship: text(formData, "relationship"),
    ec_first_name: text(formData, "ec_first_name"),
    ec_last_name: text(formData, "ec_last_name"),
    ec_relationship: text(formData, "ec_relationship"),
    ec_phone: text(formData, "ec_phone"),
    col_first_name: text(formData, "col_first_name"),
    col_last_name: text(formData, "col_last_name"),
    col_relationship: text(formData, "col_relationship"),
    col_phone: text(formData, "col_phone"),
    col_id4: text(formData, "col_id_number_last4"),
    self_phone: text(formData, "self_phone"),
    preferred_tutor: text(formData, "preferred_tutor"),
    report_path: text(formData, "report_path"),
    report_mime: text(formData, "report_mime"),
    report_size: text(formData, "report_size"),
    report_name: text(formData, "report_name"),
    report_year: text(formData, "report_year"),
    report_term: text(formData, "report_term"),
  };

  // The parent's own details come from their profile, never from the form. Whoever enrols the
  // child is always the first emergency contact and is always allowed to collect them.
  const selfName = session.profile.full_name;
  const selfPhone = normalisePhone(session.profile.phone || values.self_phone);
  const selfRelationship = values.relationship || "guardian";

  if (!values.package_code) return { error: "Choose a package.", values };
  if (!isValidName(values.first_name) || !isValidName(values.last_name)) {
    return { error: "Enter your child’s first name and last name, using letters only.", values };
  }
  const age = ageOn(values.date_of_birth);
  if (age === null) return { error: "Enter your child’s date of birth.", values };
  if (age < LEARNER_AGE.min || age > LEARNER_AGE.max) {
    return { error: `Check your child’s date of birth: we teach learners aged ${LEARNER_AGE.min} to ${LEARNER_AGE.max}.`, values };
  }
  if (!values.grade_code) return { error: "Choose your child’s grade.", values };
  // D3: a report card is required, no exceptions. The upload was checked by the API on confirm.
  if (!values.report_path) return { error: "Upload your child’s most recent school report.", values };
  if (!selfPhone) {
    return { error: "Add your phone number, e.g. 082 123 4567, so we can reach you.", values };
  }

  // Optional people: once a name is given, the rest of their details are required.
  const ecName = joinName(values.ec_first_name, values.ec_last_name);
  const ecPhone = normalisePhone(values.ec_phone);
  if (ecName) {
    if (!isValidName(values.ec_first_name) || !isValidName(values.ec_last_name)) {
      return { error: "Enter the second emergency contact’s first and last name, using letters only.", values };
    }
    if (!ecPhone) return { error: `Add a valid phone number for ${ecName}, e.g. 082 123 4567.`, values };
  }
  const colName = joinName(values.col_first_name, values.col_last_name);
  const colPhone = normalisePhone(values.col_phone);
  if (colName) {
    if (!isValidName(values.col_first_name) || !isValidName(values.col_last_name)) {
      return { error: "Enter the first and last name of the person collecting, using letters only.", values };
    }
    if (!colPhone) return { error: `Add a valid phone number for ${colName}, e.g. 082 123 4567.`, values };
    // Staff check these digits at the door before handing a child to anyone but the parent.
    if (!/^[0-9]{4}$/.test(values.col_id4)) {
      return { error: `Add the last four digits of ${colName}’s ID, so staff can check them at the door.`, values };
    }
  }

  const emergency = [
    { full_name: selfName, relationship: selfRelationship, phone: selfPhone },
    ...(ecName && ecPhone
      ? [{ full_name: ecName, relationship: values.ec_relationship || "family", phone: ecPhone }]
      : []),
  ].map((c, i) => ({ ...c, priority: i + 1 }));

  const collectors = [
    { full_name: selfName, relationship: selfRelationship, phone: selfPhone, id_number_last4: "" },
    ...(colName && colPhone
      ? [
          {
            full_name: colName,
            relationship: values.col_relationship || "family",
            phone: colPhone,
            id_number_last4: values.col_id4,
          },
        ]
      : []),
  ];

  // Subjects arrive as subject_code[] with a matching medium_<code> field.
  const subjects = formData
    .getAll("subject")
    .map(String)
    .filter(Boolean)
    .map((code) => ({
      subject_code: code,
      preferred_language_code: text(formData, `medium_${code}`),
    }));

  // The same CAPS rule the form applies: a tampered form can't ask for Accounting in Xitsonga.
  const [allSubjects, grades, languages] = await Promise.all([getSubjects(), getGrades(), getLanguages()]);
  const phaseCode = grades.find((g) => g.code === values.grade_code)?.phaseCode;
  const media = languages.filter((l) => l.isInstructionMedium);
  for (const chosen of subjects) {
    const subject = allSubjects.find((s) => s.code === chosen.subject_code);
    if (!subject) return { error: "One of the subjects isn’t one we teach. Choose again.", values };
    const allowed = instructionMedia(subject, phaseCode ? [phaseCode] : [], media);
    if (chosen.preferred_language_code && !allowed.some((l) => l.code === chosen.preferred_language_code)) {
      return { error: `${subject.name} can’t be taught in that language at this grade. Choose again.`, values };
    }
  }

  // Required consents must each be ticked. Optional ones are recorded as
  // given or withheld — never assumed, and never bundled with the rest.
  const required = formData.getAll("required_consent").map(String);
  const missing = required.filter((code) => formData.get(`consent_${code}`) !== "on");
  if (missing.length > 0) {
    return { error: "Please give each of the required consents to continue.", values };
  }
  const optional = formData.getAll("optional_consent").map(String);
  const consents = [
    ...required.map((code) => ({ consent_type_code: code, granted: true })),
    ...optional.map((code) => ({
      consent_type_code: code,
      granted: formData.get(`consent_${code}`) === "on",
    })),
  ];

  // POST /enrolments files the report card under the new learner in the same transaction.
  let enrolmentId: string;
  try {
    const enrolment = await api.post<{ id: string }>("/enrolments", {
      learner: {
        fullName: joinName(values.first_name, values.last_name),
        dateOfBirth: values.date_of_birth,
        gradeCode: values.grade_code,
        schoolName: values.school_name || undefined,
        homeLanguageCode: values.home_language_code || undefined,
        relationship: values.relationship || "guardian",
      },
      packageCode: values.package_code,
      subjects: subjects.map((s) => ({
        subjectCode: s.subject_code,
        preferredLanguageCode: s.preferred_language_code || undefined,
      })),
      emergencyContacts: emergency.map((c) => ({
        fullName: c.full_name,
        relationship: c.relationship,
        phone: c.phone,
        priority: c.priority,
      })),
      collectors: collectors.map((c) => ({
        fullName: c.full_name,
        relationship: c.relationship,
        phone: c.phone,
        idNumberLast4: c.id_number_last4 || undefined,
      })),
      consents: consents.map((c) => ({ consentTypeCode: c.consent_type_code, granted: c.granted })),
      policyVersion: POLICY_VERSION,
      preferredTutorId: values.preferred_tutor || undefined,
      reportCard: {
        path: values.report_path,
        mimeType: values.report_mime,
        sizeBytes: Number(values.report_size),
        originalName: values.report_name || "report-card",
        year: values.report_year ? Number(values.report_year) : undefined,
        term: values.report_term ? Number(values.report_term) : undefined,
      },
    });
    enrolmentId = enrolment.id;
  } catch (err) {
    return {
      error: err instanceof ApiError && err.status < 500 ? err.message : "We could not send the application. Please try again.",
      values,
    };
  }
  // The application is only sent for review once the aptitude test is done (SPEC §4.1 step 7).
  redirect(`/enrol/${enrolmentId}/assessment`);
}
