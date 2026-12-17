"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Field } from "@/components/form-field";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { applyApiError } from "@/lib/form-errors";
import type { AiExtraction, Company, Course, Paged } from "@/lib/types";

const NONE = "none";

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
  .refine((v) => !v.preferredStart || !v.preferredEnd || v.preferredEnd >= v.preferredStart, { message: "End date must not be before start date", path: ["preferredEnd"] });
type FormValues = z.infer<typeof schema>;

export function ExtractionReview({ extraction, canWrite, onClose }: { extraction: AiExtraction | null; canWrite: boolean; onClose: () => void }) {
  return (
    <Dialog open={!!extraction} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {extraction && <Body key={extraction.id} e={extraction} canWrite={canWrite} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ e, canWrite, onClose }: { e: AiExtraction; canWrite: boolean; onClose: () => void }) {
  const decidable = e.status === "PENDING_REVIEW" && canWrite;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">Proposed request <StatusBadge status={e.status} /></DialogTitle>
        <DialogDescription>
          {e.status === "PENDING_REVIEW"
            ? "Check every field against the email. Nothing is created until you accept, and it is saved as a draft."
            : "This proposal has been dealt with."}
        </DialogDescription>
      </DialogHeader>

      <details className="rounded-md border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Original email</summary>
        {/* Rendered as plain text: React escapes it, so markup inside an email can never run. */}
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">{e.sourceText}</pre>
      </details>

      {e.status === "FAILED" && (
        <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
          <p className="font-medium text-destructive">The assistant&apos;s answer was refused, so nothing was proposed.</p>
          <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">{(e.issues ?? []).map((i, k) => <li key={k}>{i}</li>)}</ul>
          <p className="mt-2 text-xs text-muted-foreground">You can create the request by hand from the Requests page.</p>
        </div>
      )}
      {e.status === "ACCEPTED" && e.requestId && (
        <p className="text-sm">Saved as a draft. <Link className="underline" href={`/requests/${e.requestId}`}>Open the request</Link></p>
      )}
      {e.status === "REJECTED" && <p className="text-sm text-muted-foreground">Rejected: {e.rejectReason}</p>}

      {e.extracted && (e.status === "PENDING_REVIEW" ? (
        decidable ? <ReviewForm e={e} onClose={onClose} /> : <p className="text-sm text-muted-foreground">You can view this proposal but not decide it.</p>
      ) : (
        <ul className="space-y-0.5 text-sm text-muted-foreground">
          <li>Company: {e.extracted.companyName ?? "-"}</li>
          <li>Participants: {e.extracted.participantCount ?? "-"}</li>
          <li>Dates: {e.extracted.preferredStart ?? "-"} to {e.extracted.preferredEnd ?? "-"}</li>
        </ul>
      ))}
    </>
  );
}

function ReviewForm({ e, onClose }: { e: AiExtraction; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const x = e.extracted!;
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const { register, control, handleSubmit, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      companyId: e.suggestedCompany?.id ?? "",
      courseId: e.suggestedCourse?.id ?? NONE,
      topic: e.suggestedCourse ? "" : (x.topic ?? ""),
      participantCount: String(x.participantCount ?? ""),
      preferredStart: x.preferredStart ?? "",
      preferredEnd: x.preferredEnd ?? "",
      deliveryMode: x.deliveryMode ?? "IN_PERSON",
      venue: x.venue ?? "",
      notes: x.notes ?? "",
    },
  });
  const courseId = useWatch({ control, name: "courseId" });
  const companies = useQuery({ queryKey: ["companies", "options"], queryFn: () => api<Paged<Company>>("/companies", { query: { status: "ACTIVE", pageSize: 100 } }) });
  const courses = useQuery({ queryKey: ["courses", "options"], queryFn: () => api<Paged<Course>>("/courses", { query: { status: "ACTIVE", pageSize: 100 } }) });

  const done = () => { void qc.invalidateQueries({ queryKey: ["ai-extractions"] }); void qc.invalidateQueries({ queryKey: ["requests"] }); };
  const accept = useMutation({
    mutationFn: (v: FormValues) =>
      api<{ requestId: string }>(`/ai/email-extractions/${e.id}/accept`, {
        method: "POST",
        body: {
          companyId: v.companyId, courseId: v.courseId === NONE ? null : v.courseId, topic: v.courseId === NONE ? v.topic : null,
          participantCount: Number(v.participantCount), preferredStart: v.preferredStart, preferredEnd: v.preferredEnd,
          deliveryMode: v.deliveryMode, venue: v.venue, notes: v.notes,
        },
      }),
    onSuccess: (r) => { toast.success("Saved as a draft request"); done(); onClose(); router.push(`/requests/${r.requestId}`); },
    onError: (err) => { applyApiError(err, setError, Object.keys(schema.shape)); done(); },
  });
  const reject = useMutation({
    mutationFn: () => api(`/ai/email-extractions/${e.id}/reject`, { method: "POST", body: { reason } }),
    onSuccess: () => { toast.success("Proposal rejected"); done(); onClose(); },
    onError: (err) => toast.error(err.message),
  });

  return (
    <form onSubmit={handleSubmit((v) => accept.mutate(v))} className="space-y-4" noValidate>
      <p className="text-xs text-muted-foreground">
        Assistant confidence: {Math.round(x.confidence * 100)}%.
        {!e.suggestedCompany && " No existing company matched. Please choose one."}
      </p>
      <Field id="r-company" label="Company" required error={errors.companyId?.message}
        hint={x.companyName ? `The email mentions: ${x.companyName}` : undefined}>
        <Controller control={control} name="companyId" render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id="r-company" className="w-full" aria-invalid={!!errors.companyId}><SelectValue placeholder="Select a company" /></SelectTrigger>
            <SelectContent>{(companies.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        )} />
      </Field>
      <Field id="r-course" label="Course" hint={x.courseName ? `The email mentions: ${x.courseName}` : undefined}>
        <Controller control={control} name="courseId" render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id="r-course" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not in the catalogue (describe below)</SelectItem>
              {(courses.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.code} - {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )} />
      </Field>
      {courseId === NONE && (
        <Field id="r-topic" label="Topic" required error={errors.topic?.message}>
          <Input id="r-topic" aria-invalid={!!errors.topic} {...register("topic")} />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="r-count" label="Participants" required error={errors.participantCount?.message}>
          <Input id="r-count" inputMode="numeric" aria-invalid={!!errors.participantCount} {...register("participantCount")} />
        </Field>
        <Field id="r-start" label="Preferred from" error={errors.preferredStart?.message}><Input id="r-start" type="date" {...register("preferredStart")} /></Field>
        <Field id="r-end" label="Preferred to" error={errors.preferredEnd?.message}><Input id="r-end" type="date" aria-invalid={!!errors.preferredEnd} {...register("preferredEnd")} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="r-mode" label="Delivery">
          <Controller control={control} name="deliveryMode" render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="r-mode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="IN_PERSON">In person</SelectItem><SelectItem value="ONLINE">Online</SelectItem></SelectContent>
            </Select>
          )} />
        </Field>
        <Field id="r-venue" label="Venue" error={errors.venue?.message}><Input id="r-venue" {...register("venue")} /></Field>
      </div>
      <Field id="r-notes" label="Notes" error={errors.notes?.message}><Textarea id="r-notes" rows={2} {...register("notes")} /></Field>

      {rejecting ? (
        <div className="space-y-2 rounded-md border p-3">
          <Field id="r-reason" label="Why reject this proposal?" required error={reason.trim().length > 0 && reason.trim().length < 3 ? "At least 3 characters" : undefined}>
            <Input id="r-reason" value={reason} onChange={(ev) => setReason(ev.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejecting(false)} disabled={reject.isPending}>Back</Button>
            <Button type="button" variant="destructive" disabled={reason.trim().length < 3 || reject.isPending} onClick={() => reject.mutate()}>
              {reject.isPending ? "Saving…" : "Reject"}
            </Button>
          </div>
        </div>
      ) : (
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setRejecting(true)} disabled={accept.isPending}>Reject</Button>
          <Button type="submit" disabled={accept.isPending}>{accept.isPending ? "Saving…" : "Accept as draft"}</Button>
        </DialogFooter>
      )}
    </form>
  );
}
