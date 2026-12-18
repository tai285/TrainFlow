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
import type { Company } from "@/lib/types";

// Mirrors the API rules so users get instant feedback. The API validates again: never trust the client.
const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(200, "Name is too long"),
  registrationNo: z.string().trim().max(50, "Too long"),
  industry: z.string().trim().max(100, "Too long"),
  email: z.union([z.literal(""), z.email("Enter a valid email address")]),
  phone: z.string().trim().refine((v) => v === "" || /^[0-9+\-\s()]{6,20}$/.test(v), "Enter a valid phone number"),
  address: z.string().trim().max(500, "Too long"),
});
type FormValues = z.infer<typeof schema>;

const toDefaults = (c?: Company | null): FormValues => ({
  name: c?.name ?? "",
  registrationNo: c?.registrationNo ?? "",
  industry: c?.industry ?? "",
  email: c?.email ?? "",
  phone: c?.phone ?? "",
  address: c?.address ?? "",
});

export function CompanyFormDialog({
  open, onOpenChange, company,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company?: Company | null; // present = edit mode
}) {
  const qc = useQueryClient();
  const editing = !!company;
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toDefaults(company) });
  const { register, handleSubmit, reset, setError, formState: { errors } } = form;

  useEffect(() => {
    if (open) reset(toDefaults(company));
  }, [open, company, reset]);

  const save = useMutation({
    mutationFn: (values: FormValues) =>
      editing
        ? api<Company>(`/companies/${company!.id}`, { method: "PATCH", body: values })
        : api<Company>("/companies", { method: "POST", body: values }),
    onSuccess: (saved) => {
      toast.success(editing ? `Updated ${saved.name}` : `Created ${saved.name} (${saved.reference})`);
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["company", saved.id] });
      void qc.invalidateQueries({ queryKey: ["company-history", saved.id] });
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        if (e.code === "REGISTRATION_NO_TAKEN") {
          setError("registrationNo", { message: e.message });
          return;
        }
        const fields = e.fieldErrors;
        const known = Object.keys(fields).filter((k) => k in schema.shape);
        if (known.length > 0) {
          for (const k of known) setError(k as keyof FormValues, { message: fields[k] });
          return;
        }
      }
      toast.error(e.message);
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit company" : "New company"}</DialogTitle>
          <DialogDescription>
            {editing ? `Update the details of ${company!.name}.` : "Add a client organisation that buys training."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <Field id="name" label="Company name" required error={errors.name?.message}>
            <Input id="name" aria-invalid={!!errors.name} {...register("name")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="registrationNo" label="Registration no." error={errors.registrationNo?.message} hint="Must be unique if provided">
              <Input id="registrationNo" aria-invalid={!!errors.registrationNo} {...register("registrationNo")} />
            </Field>
            <Field id="industry" label="Industry" error={errors.industry?.message}>
              <Input id="industry" {...register("industry")} />
            </Field>
            <Field id="email" label="Email" error={errors.email?.message}>
              <Input id="email" type="email" aria-invalid={!!errors.email} {...register("email")} />
            </Field>
            <Field id="phone" label="Phone" error={errors.phone?.message}>
              <Input id="phone" aria-invalid={!!errors.phone} {...register("phone")} />
            </Field>
          </div>
          <Field id="address" label="Address" error={errors.address?.message}>
            <Textarea id="address" rows={3} {...register("address")} />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create company"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
