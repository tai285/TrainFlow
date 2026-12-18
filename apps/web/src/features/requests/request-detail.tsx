"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarPlus, Mail, MapPin, Pencil, Send, Users, Video } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api-client";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import type { TrainingRequestRow } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { CreateSessionDialog } from "./create-session-dialog";
import { RequestFormDialog } from "./request-form-dialog";
import { RequestHistory } from "./request-history";

type ActionKind = "APPROVED" | "REJECTED" | "CANCEL";

export function RequestDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const canWrite = useCan("request:write");
  const canWriteSessions = useCan("session:write");
  const canSchedule = canWrite && canWriteSessions;
  const [sessionOpen, setSessionOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [action, setAction] = useState<ActionKind | null>(null);

  const { data: r, isLoading, error, refetch } = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<TrainingRequestRow>(`/training-requests/${id}`),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["request", id] });
    void qc.invalidateQueries({ queryKey: ["request-history", id] });
    void qc.invalidateQueries({ queryKey: ["requests"] });
    void qc.invalidateQueries({ queryKey: ["pending-approvals"] });
  };

  const submit = useMutation({
    mutationFn: () => api(`/training-requests/${id}/submit`, { method: "POST" }),
    onSuccess: () => { toast.success("Submitted for approval"); refresh(); },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-48 w-full" /></div>;
  if (error || !r) {
    const notFound = error instanceof ApiError && error.status === 404;
    const denied = error instanceof ApiError && error.status === 403;
    return (
      <div role="alert" className="rounded-lg border p-10 text-center">
        <p className="font-medium">{notFound ? "Request not found" : denied ? "Access denied" : "Could not load the request"}</p>
        <p className="text-sm text-muted-foreground">{denied ? "Your role does not include access to requests." : error?.message}</p>
        {!notFound && !denied && <Button className="mt-4" variant="outline" onClick={() => void refetch()}>Try again</Button>}
      </div>
    );
  }

  const isDraft = r.status === "DRAFT";
  const isOpen = r.status === "DRAFT" || r.status === "SUBMITTED";

  return (
    <>
      <PageHeader
        title={r.topic}
        description={`${r.reference} · ${r.company.name}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            {canWrite && isDraft && <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="size-4" /> Edit</Button>}
            {canWrite && isDraft && (
              <Button disabled={submit.isPending} onClick={() => submit.mutate()}>
                <Send className="size-4" /> {submit.isPending ? "Submitting…" : "Submit for approval"}
              </Button>
            )}
            {canSchedule && r.status === "APPROVED" && !r.session && r.course && (
              <Button onClick={() => setSessionOpen(true)}><CalendarPlus className="size-4" /> Create session</Button>
            )}
            {canWrite && isOpen && <Button variant="outline" onClick={() => setAction("CANCEL")}>Cancel request</Button>}
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Request</CardTitle></CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="flex gap-2"><Users className="mt-0.5 size-4 text-muted-foreground" /><span>{r.participantCount} participants</span></div>
            <div><span className="text-muted-foreground">Estimated fee: </span>{r.estimatedFeeSen === null ? "Not estimated (no catalogue course)" : formatMoney(r.estimatedFeeSen)}</div>
            <div className="flex gap-2"><CalendarClock className="mt-0.5 size-4 text-muted-foreground" />
              <span>{r.preferredStart ? `${formatDate(r.preferredStart)}${r.preferredEnd ? ` to ${formatDate(r.preferredEnd)}` : ""}` : "No preferred dates"}</span>
            </div>
            <div className="flex gap-2">
              {r.deliveryMode === "ONLINE" ? <Video className="mt-0.5 size-4 text-muted-foreground" /> : <MapPin className="mt-0.5 size-4 text-muted-foreground" />}
              <span>{r.deliveryMode === "ONLINE" ? "Online" : (r.venue ?? "In person, venue not set")}</span>
            </div>
            <div><span className="text-muted-foreground">Course: </span>{r.course ? `${r.course.code} - ${r.course.name}` : "Not in the catalogue"}</div>
            <div className="flex gap-2">
              {r.source === "AI_EMAIL" && <Mail className="mt-0.5 size-4 text-muted-foreground" />}
              <span>Created by {r.createdBy.fullName} on {formatDateTime(r.createdAt)}</span>
            </div>
            {r.session && (
              <p className="sm:col-span-2"><span className="text-muted-foreground">Session: </span>
                <Link className="underline" href={`/sessions/${r.session.id}`}>{r.session.reference}</Link></p>
            )}
            {r.status === "APPROVED" && !r.session && !r.course && (
              <p className="sm:col-span-2 text-muted-foreground">Not in the catalogue, so create the session by hand from Training Sessions.</p>
            )}
            {r.notes && <p className="sm:col-span-2"><span className="text-muted-foreground">Notes: </span>{r.notes}</p>}
            {r.cancelReason && <p className="sm:col-span-2"><span className="text-muted-foreground">Cancelled because: </span>{r.cancelReason}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Approval</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {r.steps.length === 0 ? (
              <p className="text-sm text-muted-foreground">The approval chain starts when the request is submitted.</p>
            ) : (
              <ol className="space-y-3">
                {r.steps.map((s) => (
                  <li key={s.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{s.stepOrder}. {s.name}</span>
                      <StatusBadge status={s.status} />
                    </div>
                    {s.decidedBy && <p className="text-xs text-muted-foreground">{s.decidedBy.fullName}{s.decidedAt ? ` · ${formatDateTime(s.decidedAt)}` : ""}</p>}
                    {s.comment && <p className="mt-0.5 text-muted-foreground">&ldquo;{s.comment}&rdquo;</p>}
                  </li>
                ))}
              </ol>
            )}
            {r.status === "SUBMITTED" &&
              (r.canDecide ? (
                <div className="flex gap-2 pt-1">
                  <Button className="flex-1" onClick={() => setAction("APPROVED")}>Approve</Button>
                  <Button className="flex-1" variant="outline" onClick={() => setAction("REJECTED")}>Reject</Button>
                </div>
              ) : (
                r.decideBlockedReason && (
                  <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">You cannot decide this step: {r.decideBlockedReason}.</p>
                )
              ))}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle>History</CardTitle></CardHeader>
        <CardContent><RequestHistory requestId={r.id} /></CardContent>
      </Card>

      <RequestFormDialog open={editOpen} onOpenChange={setEditOpen} request={r} />
      <CreateSessionDialog request={r} open={sessionOpen} onOpenChange={setSessionOpen} />
      <Dialog open={!!action} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent>
          {action && <ActionBody key={action} kind={action} requestId={r.id} onClose={() => setAction(null)} onDone={refresh} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

// Approve / reject / cancel share one dialog. State lives here so it starts empty each time it opens.
function ActionBody({
  kind, requestId, onClose, onDone,
}: { kind: ActionKind; requestId: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const needsText = kind !== "APPROVED";
  const tooShort = needsText && text.trim().length < 3;

  const run = useMutation({
    mutationFn: () =>
      kind === "CANCEL"
        ? api(`/training-requests/${requestId}/cancel`, { method: "POST", body: { reason: text } })
        : api(`/training-requests/${requestId}/decision`, { method: "POST", body: { decision: kind, comment: text } }),
    onSuccess: () => {
      toast.success(kind === "APPROVED" ? "Step approved" : kind === "REJECTED" ? "Request rejected" : "Request cancelled");
      onDone();
      onClose();
    },
    onError: (e) => { toast.error(e.message); onDone(); },
  });

  const title = kind === "APPROVED" ? "Approve this step?" : kind === "REJECTED" ? "Reject this request?" : "Cancel this request?";
  const hint =
    kind === "REJECTED" ? "Rejection ends the request. A reason is required."
      : kind === "CANCEL" ? "Pending approval steps are skipped. The record is kept."
        : "You can add an optional comment.";
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{hint}</DialogDescription>
      </DialogHeader>
      <Field id="action-text" label={kind === "APPROVED" ? "Comment" : "Reason"} required={needsText}
        error={touched && tooShort ? "Give a reason (at least 3 characters)" : undefined}>
        <Textarea id="action-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>Back</Button>
        <Button variant={kind === "APPROVED" ? "default" : "destructive"} disabled={run.isPending}
          onClick={() => (tooShort ? setTouched(true) : run.mutate())}>
          {run.isPending ? "Saving…" : kind === "APPROVED" ? "Approve" : kind === "REJECTED" ? "Reject" : "Cancel request"}
        </Button>
      </DialogFooter>
    </>
  );
}
