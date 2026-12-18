"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { applyApiError } from "@/lib/form-errors";
import type { Company, Course, Paged, TrainingRequestRow } from "@/lib/types";

const NONE = "none"; // Radix Select cannot hold an empty value

const schema = z
  .object({
    companyId: z.string().min(1, "Choose a company"),
    courseId: z.string(),
    topic: z.string().trim().max(200, "Too long"),
    participantCount: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000, "Whole number from 1 to 1000"),
    preferredStart: z.string(),
    preferredEnd: z.string(),
    deliveryMode: z.enum(["IN_PERSON", "ONLINE"]),
    venue: z.string().trim().max(300, "Too long"),
    notes: z.string().trim().max(2000, "Too long"),
  })
  .refine((v) => v.courseId !== NONE || v.topic.length >= 3, { message: "Choose a course or describe the topic (3+ characters)", path: ["topic"] })
  .refine((v) => !v.preferredStart || !v.preferredEnd || v.preferredEnd >= v.preferredStart, {
    message: "End date must not be before start date",
    path: ["preferredEnd"],
  });
type FormValues = z.infer<typeof schema>;

const toDefaults = (r?: TrainingRequestRow | null): FormValues => ({
  companyId: r?.companyId ?? "",
  courseId: r?.courseId ?? NONE,
  topic: r && !r.courseId ? r.topic : "",
  participantCount: String(r?.participantCount ?? 10),
  preferredStart: r?.preferredStart?.slice(0, 10) ?? "",
  preferredEnd: r?.preferredEnd?.slice(0, 10) ?? "",
  deliveryMode: r?.deliveryMode ?? "IN_PERSON",
  venue: r?.venue ?? "",
  notes: r?.notes ?? "",
});

export function RequestFormDialog({
  open, onOpenChange, request, onSaved,
}: { open: boolean; onOpenChange: (o: boolean) => void; request?: TrainingRequestRow | null; onSaved?: (id: string) => void }) {
  const qc = useQueryClient();
  const editing = !!request;
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(request),
  });
  useEffect(() => { if (open) reset(toDefaults(request)); }, [open, request, reset]);
  const courseId = useWatch({ control, name: "courseId" });

  const companies = useQuery({
    queryKey: ["companies", "options"],
    queryFn: () => api<Paged<Company>>("/companies", { query: { status: "ACTIVE", pageSize: 100 } }),
    enabled: open,
  });
  const courses = useQuery({
    queryKey: ["courses", "options"],
    queryFn: () => api<Paged<Course>>("/courses", { query: { status: "ACTIVE", pageSize: 100 } }),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        ...(editing ? {} : { companyId: v.companyId }),
        courseId: v.courseId === NONE ? null : v.courseId,
        topic: v.courseId === NONE ? v.topic : null,
        participantCount: Number(v.participantCount),
        preferredStart: v.preferredStart,
        preferredEnd: v.preferredEnd,
        deliveryMode: v.deliveryMode,
        venue: v.venue,
        notes: v.notes,
      };
      return editing
        ? api<TrainingRequestRow>(`/training-requests/${request!.id}`, { method: "PATCH", body })
        : api<TrainingRequestRow>("/training-requests", { method: "POST", body });
    },
    onSuccess: (r) => {
      toast.success(editing ? `Updated ${r.reference}` : `Created draft ${r.reference}`);
      void qc.invalidateQueries({ queryKey: ["requests"] });
      void qc.invalidateQueries({ queryKey: ["request", r.id] });
      onOpenChange(false);
      onSaved?.(r.id);
    },
    onError: (e) => applyApiError(e, setError, Object.keys(schema.shape)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit request" : "New training request"}</DialogTitle>
          <DialogDescription>Saved as a draft. Submit it from the request page to start the approval chain.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <Field id="companyId" label="Company" required error={errors.companyId?.message}>
            <Controller
              control={control}
              name="companyId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={editing}>
                  <SelectTrigger id="companyId" className="w-full" aria-invalid={!!errors.companyId}><SelectValue placeholder="Select a company" /></SelectTrigger>
                  <SelectContent>{(companies.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field id="courseId" label="Course" hint="Pick a catalogue course for an automatic fee estimate">
            <Controller
              control={control}
              name="courseId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="courseId" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not in the catalogue (describe below)</SelectItem>
                    {(courses.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.code} - {c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          {courseId === NONE && (
            <Field id="topic" label="Topic" required error={errors.topic?.message}>
              <Input id="topic" aria-invalid={!!errors.topic} {...register("topic")} />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="participantCount" label="Participants" required error={errors.participantCount?.message}>
              <Input id="participantCount" inputMode="numeric" aria-invalid={!!errors.participantCount} {...register("participantCount")} />
            </Field>
            <Field id="preferredStart" label="Preferred from" error={errors.preferredStart?.message}>
              <Input id="preferredStart" type="date" {...register("preferredStart")} />
            </Field>
            <Field id="preferredEnd" label="Preferred to" error={errors.preferredEnd?.message}>
              <Input id="preferredEnd" type="date" aria-invalid={!!errors.preferredEnd} {...register("preferredEnd")} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="deliveryMode" label="Delivery">
              <Controller
                control={control}
                name="deliveryMode"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="deliveryMode" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="IN_PERSON">In person</SelectItem>
                      <SelectItem value="ONLINE">Online</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field id="venue" label="Venue" error={errors.venue?.message}>
              <Input id="venue" {...register("venue")} />
            </Field>
          </div>
          <Field id="notes" label="Notes" error={errors.notes?.message}>
            <Textarea id="notes" rows={3} {...register("notes")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Save draft"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
