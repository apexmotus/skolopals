"use server";

import { revalidatePath } from "next/cache";
import { api, ApiError } from "@skolopals/shared/api";
import type { UploadedFile } from "@/components/uploads/upload-field";

export type ClearanceState = { error?: string; ok?: string };

/** The API files it on the tutor's record (it also serves applicants, from the main site's /teach). */
export async function uploadPoliceClearance(file: UploadedFile): Promise<ClearanceState> {
  try {
    await api.post("/tutor-applications/me/police-clearance", {
      path: file.path,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      originalName: file.originalName,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { error: error.message };
    return { error: "We could not send your certificate. Check your connection and try again." };
  }
  revalidatePath("/tutor");
  return { ok: "Thank you. The centre has been told your certificate is in." };
}
