"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { applyApiError } from "@/lib/form-errors";
import type { TrainingRequestRow } from "@/lib/types";

const schema = z
  .object({
    startsAt: z.string().min(1, "Choose when it starts"),
    endsAt: z.string().min(1, "Choose when it ends"),
    venue: z.string().trim().max(300, "Too long"),
    capacity: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000, "Whole number from 1 to 1000"),
  })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { message: "It must end after it starts", path: ["endsAt"] });
type FormValues = z.infer<typeof schema>;

// The date pickers give local wall-clock values; the business runs on Malaysia time (UTC+8, no daylight saving).
export const toMalaysiaIso = (local: string) => new Date(`${local}:00+08:00`).toISOString();

export function CreateSessionDialog({ request, open, onOpenChange }: { request: TrainingRequestRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <Body request={request} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function Body({ request, onClose }: { request: TrainingRequestRow; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const start = request.preferredStart ? `${request.preferredStart.slice(0, 10)}T09:00` : "";
  const end = request.preferredEnd ? `${request.preferredEnd.slice(0, 10)}T17:00` : start ? start.replace("T09:00", "T17:00") : "";
  const { register, handleSubmit, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { startsAt: start, endsAt: end, venue: request.venue ?? "", capacity: String(request.participantCount) },
  });

  const save = useMutation({
    mutationFn: (v: FormValues) =>
      api<{ sessionId: string }>(`/training-requests/${request.id}/create-session`, {
        method: "POST",
        body: { startsAt: toMalaysiaIso(v.startsAt), endsAt: toMalaysiaIso(v.endsAt), venue: v.venue, capacity: Number(v.capacity) },
      }),
    onSuccess: (r) => {
      toast.success("Session created");
      void qc.invalidateQueries({ queryKey: ["request", request.id] });
      void qc.invalidateQueries({ queryKey: ["request-history", request.id] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      onClose();
      router.push(`/sessions/${r.sessionId}`);
    },
    onError: (e) => {
      applyApiError(e, setError, Object.keys(schema.shape));
      void qc.invalidateQueries({ queryKey: ["request", request.id] }); // someone may have scheduled it already
    },
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Create session for {request.reference}</DialogTitle>
        <DialogDescription>
          {request.course?.name} for {request.company.name}. The session starts as a draft; open it for enrolment and assign trainers from its page.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cs-start" label="Starts" required hint="Malaysia time" error={errors.startsAt?.message}>
            <Input id="cs-start" type="datetime-local" aria-invalid={!!errors.startsAt} {...register("startsAt")} />
          </Field>
          <Field id="cs-end" label="Ends" required hint="Malaysia time" error={errors.endsAt?.message}>
            <Input id="cs-end" type="datetime-local" aria-invalid={!!errors.endsAt} {...register("endsAt")} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cs-venue" label="Venue" required={request.deliveryMode === "IN_PERSON"} error={errors.venue?.message}><Input id="cs-venue" {...register("venue")} /></Field>
          <Field id="cs-capacity" label="Seats" required error={errors.capacity?.message}>
            <Input id="cs-capacity" inputMode="numeric" aria-invalid={!!errors.capacity} {...register("capacity")} />
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Creating…" : "Create session"}</Button>
        </DialogFooter>
      </form>
    </>
  );
}
