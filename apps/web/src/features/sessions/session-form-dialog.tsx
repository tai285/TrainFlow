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
import { api } from "@/lib/api-client";
import { isoToLocalInput, localInputToIso } from "@/lib/datetime";
import { applyApiError } from "@/lib/form-errors";
import type { Course, Paged, SessionDetail } from "@/lib/types";

const schema = z
  .object({
    courseId: z.string().min(1, "Choose a course"),
    startsAt: z.string().min(1, "Choose a start date and time"),
    endsAt: z.string().min(1, "Choose an end date and time"),
    deliveryMode: z.enum(["IN_PERSON", "ONLINE"]),
    venue: z.string().trim().max(300, "Too long"),
    onlineUrl: z.string().trim().refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Enter a full URL starting with http(s)://"),
    capacity: z.string().refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000), "Whole number from 1 to 1000"),
  })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { message: "End must be after the start", path: ["endsAt"] });
type FormValues = z.infer<typeof schema>;

const toDefaults = (s?: SessionDetail | null): FormValues => ({
  courseId: s?.courseId ?? "",
  startsAt: s ? isoToLocalInput(s.startsAt) : "",
  endsAt: s ? isoToLocalInput(s.endsAt) : "",
  deliveryMode: s?.deliveryMode ?? "IN_PERSON",
  venue: s?.venue ?? "",
  onlineUrl: s?.onlineUrl ?? "",
  capacity: s ? String(s.capacity) : "",
});

export function SessionFormDialog({
  open, onOpenChange, session,
}: { open: boolean; onOpenChange: (o: boolean) => void; session?: SessionDetail | null }) {
  const qc = useQueryClient();
  const editing = !!session;
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(session),
  });
  useEffect(() => { if (open) reset(toDefaults(session)); }, [open, session, reset]);

  const courses = useQuery({
    queryKey: ["courses", "options"],
    queryFn: () => api<Paged<Course>>("/courses", { query: { status: "ACTIVE", pageSize: 100 } }),
    enabled: open && !editing,
  });
  const mode = useWatch({ control, name: "deliveryMode" });

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        ...(editing ? {} : { courseId: v.courseId }),
        startsAt: localInputToIso(v.startsAt),
        endsAt: localInputToIso(v.endsAt),
        deliveryMode: v.deliveryMode,
        venue: v.venue,
        onlineUrl: v.onlineUrl,
        ...(v.capacity ? { capacity: Number(v.capacity) } : {}),
      };
      return editing
        ? api<SessionDetail>(`/sessions/${session!.id}`, { method: "PATCH", body })
        : api<SessionDetail>("/sessions", { method: "POST", body });
    },
    onSuccess: (s) => {
      toast.success(editing ? `Updated ${s.reference}` : `Created ${s.reference}`);
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      void qc.invalidateQueries({ queryKey: ["session", s.id] });
      onOpenChange(false);
    },
    onError: (e) => applyApiError(e, setError, Object.keys(schema.shape)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit session" : "New session"}</DialogTitle>
          <DialogDescription>Times are Malaysia time. New sessions start as drafts; open one to accept enrolments.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          {!editing && (
            <Field id="courseId" label="Course" required error={errors.courseId?.message}>
              <Controller
                control={control}
                name="courseId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="courseId" className="w-full" aria-invalid={!!errors.courseId}><SelectValue placeholder="Select a course" /></SelectTrigger>
                    <SelectContent>
                      {(courses.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.code} - {c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="startsAt" label="Starts" required error={errors.startsAt?.message}>
              <Input id="startsAt" type="datetime-local" aria-invalid={!!errors.startsAt} {...register("startsAt")} />
            </Field>
            <Field id="endsAt" label="Ends" required error={errors.endsAt?.message}>
              <Input id="endsAt" type="datetime-local" aria-invalid={!!errors.endsAt} {...register("endsAt")} />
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
            <Field id="capacity" label="Capacity" error={errors.capacity?.message} hint="Blank = course maximum">
              <Input id="capacity" inputMode="numeric" aria-invalid={!!errors.capacity} {...register("capacity")} />
            </Field>
          </div>
          {mode === "IN_PERSON" ? (
            <Field id="venue" label="Venue" error={errors.venue?.message}>
              <Input id="venue" {...register("venue")} />
            </Field>
          ) : (
            <Field id="onlineUrl" label="Meeting link" error={errors.onlineUrl?.message}>
              <Input id="onlineUrl" aria-invalid={!!errors.onlineUrl} {...register("onlineUrl")} />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create session"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
