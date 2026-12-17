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
import { api, ApiError } from "@/lib/api-client";
import type { CompanyContact } from "@/lib/types";

const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(200, "Name is too long"),
  jobTitle: z.string().trim().max(100, "Too long"),
  email: z.union([z.literal(""), z.email("Enter a valid email address")]),
  phone: z.string().trim().refine((v) => v === "" || /^[0-9+\-\s()]{6,20}$/.test(v), "Enter a valid phone number"),
  isPrimary: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const toDefaults = (c?: CompanyContact | null): FormValues => ({
  name: c?.name ?? "",
  jobTitle: c?.jobTitle ?? "",
  email: c?.email ?? "",
  phone: c?.phone ?? "",
  isPrimary: c?.isPrimary ?? false,
});

export function ContactFormDialog({
  open, onOpenChange, companyId, contact,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  contact?: CompanyContact | null;
}) {
  const qc = useQueryClient();
  const editing = !!contact;
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toDefaults(contact),
  });

  useEffect(() => {
    if (open) reset(toDefaults(contact));
  }, [open, contact, reset]);

  const save = useMutation({
    mutationFn: (values: FormValues) =>
      editing
        ? api(`/companies/${companyId}/contacts/${contact!.id}`, { method: "PATCH", body: values })
        : api(`/companies/${companyId}/contacts`, { method: "POST", body: values }),
    onSuccess: () => {
      toast.success(editing ? "Contact updated" : "Contact added");
      void qc.invalidateQueries({ queryKey: ["company", companyId] });
      void qc.invalidateQueries({ queryKey: ["company-history", companyId] });
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit contact" : "Add contact"}</DialogTitle>
          <DialogDescription>A person at the company we communicate with.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <Field id="c-name" label="Full name" required error={errors.name?.message}>
            <Input id="c-name" aria-invalid={!!errors.name} {...register("name")} />
          </Field>
          <Field id="c-title" label="Job title" error={errors.jobTitle?.message}>
            <Input id="c-title" {...register("jobTitle")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="c-email" label="Email" error={errors.email?.message}>
              <Input id="c-email" type="email" aria-invalid={!!errors.email} {...register("email")} />
            </Field>
            <Field id="c-phone" label="Phone" error={errors.phone?.message}>
              <Input id="c-phone" aria-invalid={!!errors.phone} {...register("phone")} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 rounded border-input" {...register("isPrimary")} />
            Primary contact
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Add contact"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
