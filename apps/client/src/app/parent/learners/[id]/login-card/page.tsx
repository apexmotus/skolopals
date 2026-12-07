import Link from "next/link";
import { notFound } from "next/navigation";
import { api, ApiError } from "@skolopals/shared/api";
import { Logo } from "@skolopals/ui/logo";
import type { LearnerLogin } from "../../actions";
import { PrintButton } from "./print-button";

export const metadata = { title: "Login card" };

/** A card to print or keep: the Student ID and where to sign in. Never the password (SPEC §6.2). */
export default async function LoginCardPage({ params }: PageProps<"/parent/learners/[id]/login-card">) {
  const { id } = await params;
  const login = await api.get<LearnerLogin>(`/learners/${id}/login`).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
  if (!login?.studentNumber || login.status === "none") notFound();

  const site = (process.env.NEXT_PUBLIC_LEARNER_SITE_URL ?? "").replace(/^https?:\/\//, "");

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link href={`/parent/learners/${id}`} className="text-[12px] text-accent underline-offset-2 hover:underline">
          ← Back
        </Link>
        <PrintButton />
      </div>
      <div className="flex w-full max-w-[420px] flex-col gap-4 rounded-[12px] border-2 border-dashed border-line p-6 print:border-black print:text-black">
        <Logo height={36} />
        <p className="text-[18px] font-bold">{login.fullName}</p>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted print:text-black">Student ID</span>
          <span className="text-[28px] font-bold tracking-wider">{login.studentNumber}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted print:text-black">Sign in at</span>
          <span className="text-[16px] font-semibold">{site}</span>
        </div>
        <p className="text-[12px] leading-[1.6] text-muted print:text-black">
          Your password is the one your parent chose. Keep it secret. If you forget it, ask your parent to set a new one.
        </p>
      </div>
    </>
  );
}
