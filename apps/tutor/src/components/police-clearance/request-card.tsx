"use client";

import { useState, useTransition } from "react";
import { Button, Card, CardTitle, FormMessage } from "@skolopals/ui/ui";
import { UploadField, type UploadedFile } from "@/components/uploads/upload-field";
import { uploadPoliceClearance, type ClearanceState } from "./actions";

/** Shown on the overview when the centre has asked an approved tutor for a police clearance. */
export function PoliceClearanceRequestCard({ note }: { note: string }) {
  const [file, setFile] = useState<UploadedFile | null>(null);
  const [state, setState] = useState<ClearanceState>({});
  const [pending, startTransition] = useTransition();

  if (state.ok) {
    return (
      <Card className="border-success">
        <FormMessage tone="success">{state.ok}</FormMessage>
      </Card>
    );
  }

  return (
    <Card className="border-accent">
      <CardTitle>We need your police clearance certificate</CardTitle>
      {note ? <p className="whitespace-pre-wrap text-[14px] leading-[1.6] text-ink">{note}</p> : null}
      <p className="text-[13px] text-muted">A PDF or a clear photo of your SAPS certificate.</p>
      <UploadField purpose="tutor_police_clearance" label="Police clearance certificate" value={file} onChange={setFile} />
      <Button
        type="button"
        className="w-fit"
        disabled={!file || pending}
        onClick={() => {
          if (!file) return;
          startTransition(async () => setState(await uploadPoliceClearance(file)));
        }}
      >
        {pending ? "Sending…" : "Send certificate"}
      </Button>
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
    </Card>
  );
}
