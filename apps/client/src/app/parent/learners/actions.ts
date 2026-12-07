"use server";

import { revalidatePath } from "next/cache";
import { api, ApiError } from "@skolopals/shared/api";
import { requireRole } from "@skolopals/shared/auth";
import * as edit from "@skolopals/shared/learner-edit";
import type { LearnerEditState } from "@skolopals/shared/learner-edit";

async function run(
  formData: FormData,
  write: (fd: FormData) => Promise<LearnerEditState>,
): Promise<LearnerEditState> {
  await requireRole("parent");
  const result = await write(formData);
  if (result.ok) {
    revalidatePath("/parent/learners");
    revalidatePath(`/parent/learners/${String(formData.get("learner_id") ?? "")}`);
  }
  return result;
}

export async function updateLearner(_prev: LearnerEditState, formData: FormData) {
  return run(formData, (fd) => edit.updateLearnerDetails(fd, { allowStatus: false }));
}

export async function addEmergencyContact(_prev: LearnerEditState, formData: FormData) {
  return run(formData, edit.addEmergencyContact);
}

export async function removeEmergencyContact(_prev: LearnerEditState, formData: FormData) {
  return run(formData, edit.removeEmergencyContact);
}

export async function addCollector(_prev: LearnerEditState, formData: FormData) {
  return run(formData, edit.addCollector);
}

export async function removeCollector(_prev: LearnerEditState, formData: FormData) {
  return run(formData, edit.removeCollector);
}

export async function setLeaveAlone(_prev: LearnerEditState, formData: FormData) {
  return run(formData, edit.setLeaveAlone);
}

/** `GET /learners/:id/login` (api/src/modules/learner-logins). */
export type LearnerLogin = {
  learnerId: string;
  fullName: string;
  studentNumber?: string;
  status: "none" | "active" | "disabled";
  loginEnabledByDefault: boolean;
  lastSignInAt?: string;
};

export type LearnerLoginState = { error?: string; ok?: string };

/** Creates the learner's login with the password the parent chose, or sets a new one. */
export async function setLearnerPassword(_prev: LearnerLoginState, formData: FormData): Promise<LearnerLoginState> {
  await requireRole("parent");
  const learnerId = String(formData.get("learner_id") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== confirm) return { error: "The passwords don’t match." };

  try {
    const login = await api.put<LearnerLogin>(`/learners/${learnerId}/login`, { password });
    revalidatePath(`/parent/learners/${learnerId}`);
    return { ok: `Done. ${login.fullName.split(" ")[0]} can sign in now.` };
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { error: error.message };
    return { error: "We couldn’t save the password. Please try again." };
  }
}

/** Switches the learner's login off. Setting a new password switches it back on. */
export async function disableLearnerLogin(learnerId: string): Promise<LearnerLoginState> {
  await requireRole("parent");
  try {
    await api.delete(`/learners/${learnerId}/login`);
    revalidatePath(`/parent/learners/${learnerId}`);
    return { ok: "The login is off." };
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { error: error.message };
    return { error: "We couldn’t switch the login off. Please try again." };
  }
}
