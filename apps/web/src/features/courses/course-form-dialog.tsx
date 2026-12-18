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
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api-client";
import { applyApiError, isMoney, rmToSen, senToRm } from "@/lib/form-errors";
import type { Course, CourseCategory } from "@/lib/types";

const intField = (label: string, min: number, max: number) =>
  z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, `${label} must be a whole number from ${min} to ${max}`);

const schema = z
  .object({
    code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9-]{1,19}$/, "Use 2-20 letters, digits or hyphens"),
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(200, "Name is too long"),
    categoryId: z.string().min(1, "Choose a category"),
    description: z.string().trim().max(5000, "Too long"),
    objectives: z.string().trim().max(5000, "Too long"),
    durationDays: intField("Duration", 1, 365),
    feeRm: z.string().refine(isMoney, "Enter an amount in RM, up to 2 decimals"),
    minParticipants: intField("Minimum", 1, 1000),
    maxParticipants: intField("Maximum", 1, 1000),
  })
  .refine((v) => Number(v.maxParticipants) >= Number(v.minParticipants), {
    message: "Maximum must be at least the minimum",
    path: ["maxParticipants"],
  });
type FormValues = z.infer<typeof schema>;

const toDefaults = (c?: Course | null): FormValues => ({
  code: c?.code ?? "",
  name: c?.name ?? "",
  categoryId: c?.categoryId ?? "",
  description: c?.description ?? "",
  objectives: c?.objectives ?? "",
  durationDays: String(c?.durationDays ?? 1),
  feeRm: c ? senToRm(c.feeSen) : "",
  minParticipants: String(c?.minParticipants ?? 1),
  maxParticipants: String(c?.maxParticipants ?? 20),
});

export function CourseFormDialog({
  open, onOpenChange, course,
}: { open: boolean; onOpenChange: (o: boolean) => void; course?: Course | null }) {
  const qc = useQueryClient();
  const editing = !!course;
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(course),
  });
  useEffect(() => { if (open) reset(toDefaults(course)); }, [open, course, reset]);

  const categories = useQuery({
    queryKey: ["course-categories"],
    queryFn: () => api<CourseCategory[]>("/course-categories"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = {
        code: v.code, name: v.name, categoryId: v.categoryId, description: v.description, objectives: v.objectives,
        durationDays: Number(v.durationDays), feeSen: rmToSen(v.feeRm),
        minParticipants: Number(v.minParticipants), maxParticipants: Number(v.maxParticipants),
      };
      return editing
        ? api<Course>(`/courses/${course!.id}`, { method: "PATCH", body })
        : api<Course>("/courses", { method: "POST", body });
    },
    onSuccess: (c) => {
      toast.success(editing ? `Updated ${c.name}` : `Created ${c.name} (${c.reference})`);
      void qc.invalidateQueries({ queryKey: ["courses"] });
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "COURSE_CODE_TAKEN") {
        setError("code", { message: e.message });
        return;
      }
      applyApiError(e, setError, Object.keys(schema.shape));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit course" : "New course"}</DialogTitle>
          <DialogDescription>A training course in the catalogue. The fee is per participant.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="code" label="Code" required error={errors.code?.message} hint="e.g. XL-ADV">
              <Input id="code" aria-invalid={!!errors.code} {...register("code")} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="name" label="Course name" required error={errors.name?.message}>
                <Input id="name" aria-invalid={!!errors.name} {...register("name")} />
              </Field>
            </div>
          </div>
          <Field id="categoryId" label="Category" required error={errors.categoryId?.message}>
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="categoryId" className="w-full" aria-invalid={!!errors.categoryId}><SelectValue placeholder="Select a category" /></SelectTrigger>
                  <SelectContent>
                    {(categories.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field id="durationDays" label="Days" required error={errors.durationDays?.message}>
              <Input id="durationDays" inputMode="numeric" aria-invalid={!!errors.durationDays} {...register("durationDays")} />
            </Field>
            <Field id="feeRm" label="Fee (RM)" required error={errors.feeRm?.message}>
              <Input id="feeRm" inputMode="decimal" aria-invalid={!!errors.feeRm} {...register("feeRm")} />
            </Field>
            <Field id="minParticipants" label="Min seats" required error={errors.minParticipants?.message}>
              <Input id="minParticipants" inputMode="numeric" aria-invalid={!!errors.minParticipants} {...register("minParticipants")} />
            </Field>
            <Field id="maxParticipants" label="Max seats" required error={errors.maxParticipants?.message}>
              <Input id="maxParticipants" inputMode="numeric" aria-invalid={!!errors.maxParticipants} {...register("maxParticipants")} />
            </Field>
          </div>
          <Field id="description" label="Description" error={errors.description?.message}>
            <Textarea id="description" rows={3} {...register("description")} />
          </Field>
          <Field id="objectives" label="Learning objectives" error={errors.objectives?.message}>
            <Textarea id="objectives" rows={3} {...register("objectives")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create course"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
