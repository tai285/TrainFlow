"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { useCurrentUser } from "@/lib/user-context";
import { ROLE_OPTIONS, type UserRow } from "./roles";

const schema = z.object({
  fullName: z.string().trim().min(2, "Name must be at least 2 characters").max(120, "Name is too long"),
  email: z.email("Enter a valid email address"),
  role: z.string().min(1, "Choose a role"),
});
type FormValues = z.infer<typeof schema>;

type Created = UserRow & { temporaryPassword: string };

export function UserFormDialog({
  open, onOpenChange, user, onCreated,
}: { open: boolean; onOpenChange: (o: boolean) => void; user: UserRow | null; onCreated: (u: Created) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <Body key={user?.id ?? "new"} user={user} onClose={() => onOpenChange(false)} onCreated={onCreated} />}</DialogContent>
    </Dialog>
  );
}

// Mounted only while the dialog is open, so the form always starts from the right values.
function Body({ user, onClose, onCreated }: { user: UserRow | null; onClose: () => void; onCreated: (u: Created) => void }) {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const editing = !!user;
  const roles = ROLE_OPTIONS.filter((r) => r.value !== "SUPER_ADMIN" || me.role === "SUPER_ADMIN");
  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: user?.fullName ?? "", email: user?.email ?? "", role: user?.role ?? "OPERATIONS" },
  });

  const save = useMutation({
    mutationFn: (v: FormValues) =>
      editing
        ? api<UserRow>(`/users/${user!.id}`, { method: "PATCH", body: { fullName: v.fullName, role: v.role } })
        : api<Created>("/users", { method: "POST", body: v }),
    onSuccess: (u) => {
      void qc.invalidateQueries({ queryKey: ["users"] });
      onClose();
      if (editing) toast.success(`Updated ${u.fullName}`);
      else onCreated(u as Created);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "EMAIL_TAKEN") return setError("email", { message: e.message });
      applyApiError(e, setError, Object.keys(schema.shape));
    },
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? "Edit user" : "New user"}</DialogTitle>
        <DialogDescription>
          {editing ? "Change the name or role. The email cannot be changed." : "A temporary password is generated and shown once after you save."}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
        <Field id="user-name" label="Full name" required error={errors.fullName?.message}>
          <Input id="user-name" aria-invalid={!!errors.fullName} {...register("fullName")} />
        </Field>
        <Field id="user-email" label="Email" required error={errors.email?.message}>
          <Input id="user-email" type="email" disabled={editing} aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field id="user-role" label="Role" required error={errors.role?.message}>
          <Controller control={control} name="role" render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="user-role" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{roles.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          )} />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Create user"}</Button>
        </DialogFooter>
      </form>
    </>
  );
}
