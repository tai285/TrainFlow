"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";

interface CancelResult {
  nextWaitlisted: { id: string; reference: string; participant: { fullName: string } } | null;
}

// Cancelling frees a seat. The API reports who is next on the waitlist; promotion stays a deliberate human step.
export function CancelEnrolmentDialog({
  enrolment, onClose,
}: { enrolment: { id: string; participantName: string } | null; onClose: () => void }) {
  return (
    <Dialog open={!!enrolment} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{enrolment && <CancelBody key={enrolment.id} enrolment={enrolment} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

// State lives here so it starts fresh every time the dialog opens.
function CancelBody({ enrolment, onClose }: { enrolment: { id: string; participantName: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);

  const cancel = useMutation({
    mutationFn: () => api<CancelResult>(`/enrolments/${enrolment.id}/cancel`, { method: "POST", body: { reason } }),
    onSuccess: (r) => {
      toast.success("Enrolment cancelled");
      if (r.nextWaitlisted) toast.info(`${r.nextWaitlisted.participant.fullName} is next on the waitlist and can now be promoted.`);
      void qc.invalidateQueries({ queryKey: ["enrolments"] });
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  const tooShort = reason.trim().length < 3;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Cancel enrolment for {enrolment.participantName}?</DialogTitle>
        <DialogDescription>The seat is released. The record is kept for the audit trail.</DialogDescription>
      </DialogHeader>
      <Field id="cancel-reason" label="Reason" required error={touched && tooShort ? "Give a reason (at least 3 characters)" : undefined}>
        <Textarea id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={cancel.isPending}>Keep enrolment</Button>
        <Button variant="destructive" disabled={cancel.isPending} onClick={() => (tooShort ? setTouched(true) : cancel.mutate())}>
          {cancel.isPending ? "Cancelling…" : "Cancel enrolment"}
        </Button>
      </DialogFooter>
    </>
  );
}
