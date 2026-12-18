"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api-client";
import { applyApiError, isMoney, rmToSen, senToRm } from "@/lib/form-errors";
import type { Trainer } from "@/lib/types";

const schema = z.object({
  fullName: z.string().trim().min(2, "Name must be at least 2 characters").max(200, "Name is too long"),
  email: z.email("Enter a valid email address"),
  phone: z.string().trim().refine((v) => v === "" || /^[0-9+\-\s()]{6,20}$/.test(v), "Enter a valid phone number"),
  expertise: z.string().trim().max(600, "Too long"),
  qualifications: z.string().trim().max(2000, "Too long"),
  dailyRateRm: z.string().refine(isMoney, "Enter an amount in RM, up to 2 decimals"),
});
type FormValues = z.infer<typeof schema>;

const toDefaults = (t?: Trainer | null): FormValues => ({
  fullName: t?.fullName ?? "",
  email: t?.email ?? "",
  phone: t?.phone ?? "",
  expertise: t?.expertise.join(", ") ?? "",
  qualifications: t?.qualifications ?? "",
  dailyRateRm: t ? senToRm(t.dailyRateSen) : "0.00",
});

export function TrainerFormDialog({
  open, onOpenChange, trainer,
}: { open: boolean; onOpenChange: (o: boolean) => void; trainer?: Trainer | null }) {
  const qc = useQueryClient();
  const editing = !!trainer;
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(trainer),
  });
  useEffect(() => { if (open) reset(toDefaults(trainer)); }, [open, trainer, reset]);

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        fullName: v.fullName, email: v.email, phone: v.phone, qualifications: v.qualifications,
        expertise: v.expertise.split(",").map((s) => s.trim()).filter(Boolean),
        dailyRateSen: rmToSen(v.dailyRateRm),
      };
      return editing
        ? api<Trainer>(`/trainers/${trainer!.id}`, { method: "PATCH", body })
        : api<Trainer>("/trainers", { method: "POST", body });
    },
    onSuccess: (t) => {
      toast.success(editing ? `Updated ${t.fullName}` : `Created ${t.fullName} (${t.reference})`);
      void qc.invalidateQueries({ queryKey: ["trainers"] });
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "TRAINER_EMAIL_TAKEN") {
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
          <DialogTitle>{editing ? "Edit trainer" : "New trainer"}</DialogTitle>
          <DialogDescription>Trainers can be assigned to sessions when they are free and not on leave.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <Field id="fullName" label="Full name" required error={errors.fullName?.message}>
            <Input id="fullName" aria-invalid={!!errors.fullName} {...register("fullName")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="email" label="Email" required error={errors.email?.message}>
              <Input id="email" type="email" aria-invalid={!!errors.email} {...register("email")} />
            </Field>
            <Field id="phone" label="Phone" error={errors.phone?.message}>
              <Input id="phone" aria-invalid={!!errors.phone} {...register("phone")} />
            </Field>
          </div>
          <Field id="expertise" label="Expertise" error={errors.expertise?.message} hint="Separate topics with commas, e.g. Excel, Data Analytics">
            <Input id="expertise" {...register("expertise")} />
          </Field>
          <Field id="dailyRateRm" label="Daily rate (RM)" required error={errors.dailyRateRm?.message}>
            <Input id="dailyRateRm" inputMode="decimal" aria-invalid={!!errors.dailyRateRm} {...register("dailyRateRm")} />
          </Field>
          <Field id="qualifications" label="Qualifications" error={errors.qualifications?.message}>
            <Textarea id="qualifications" rows={3} {...register("qualifications")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create trainer"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
