"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, ApiError } from "@/lib/api-client";
import { applyApiError } from "@/lib/form-errors";
import type { Company, Paged, Participant } from "@/lib/types";

const schema = z.object({
  companyId: z.string().min(1, "Choose a company"),
  fullName: z.string().trim().min(2, "Name must be at least 2 characters").max(200, "Name is too long"),
  email: z.union([z.literal(""), z.email("Enter a valid email address")]),
  phone: z.string().trim().refine((v) => v === "" || /^[0-9+\-\s()]{6,20}$/.test(v), "Enter a valid phone number"),
  jobTitle: z.string().trim().max(100, "Too long"),
  department: z.string().trim().max(100, "Too long"),
});
type FormValues = z.infer<typeof schema>;

const toDefaults = (p?: Participant | null): FormValues => ({
  companyId: p?.companyId ?? "",
  fullName: p?.fullName ?? "",
  email: p?.email ?? "",
  phone: p?.phone ?? "",
  jobTitle: p?.jobTitle ?? "",
  department: p?.department ?? "",
});

export function ParticipantFormDialog({
  open, onOpenChange, participant,
}: { open: boolean; onOpenChange: (o: boolean) => void; participant?: Participant | null }) {
  const qc = useQueryClient();
  const editing = !!participant;
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(participant),
  });
  useEffect(() => { if (open) reset(toDefaults(participant)); }, [open, participant, reset]);

  const companies = useQuery({
    queryKey: ["companies", "options"],
    queryFn: () => api<Paged<Company>>("/companies", { query: { status: "ACTIVE", pageSize: 100 } }),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: (v: FormValues) =>
      editing
        ? api<Participant>(`/participants/${participant!.id}`, { method: "PATCH", body: v })
        : api<Participant>("/participants", { method: "POST", body: v }),
    onSuccess: (p) => {
      toast.success(editing ? `Updated ${p.fullName}` : `Created ${p.fullName} (${p.reference})`);
      void qc.invalidateQueries({ queryKey: ["participants"] });
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "PARTICIPANT_EMAIL_TAKEN") {
        setError("email", { message: e.message });
        return;
      }
      applyApiError(e, setError, Object.keys(schema.shape));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit participant" : "New participant"}</DialogTitle>
          <DialogDescription>A person who attends training on behalf of a company.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <Field id="companyId" label="Company" required error={errors.companyId?.message}>
            <Controller
              control={control}
              name="companyId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={editing}>
                  <SelectTrigger id="companyId" className="w-full" aria-invalid={!!errors.companyId}><SelectValue placeholder="Select a company" /></SelectTrigger>
                  <SelectContent>
                    {(companies.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field id="fullName" label="Full name" required error={errors.fullName?.message}>
            <Input id="fullName" aria-invalid={!!errors.fullName} {...register("fullName")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="email" label="Email" error={errors.email?.message}>
              <Input id="email" type="email" aria-invalid={!!errors.email} {...register("email")} />
            </Field>
            <Field id="phone" label="Phone" error={errors.phone?.message}>
              <Input id="phone" aria-invalid={!!errors.phone} {...register("phone")} />
            </Field>
            <Field id="jobTitle" label="Job title" error={errors.jobTitle?.message}>
              <Input id="jobTitle" {...register("jobTitle")} />
            </Field>
            <Field id="department" label="Department" error={errors.department?.message}>
              <Input id="department" {...register("department")} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create participant"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
