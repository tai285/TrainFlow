"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, MapPin, Pencil, Plus, UserPlus, Video, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api-client";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { Paged, SessionDetail as Data, SessionStatus, Trainer } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { AttendancePanel } from "../attendance/attendance-panel";
import { CancelEnrolmentDialog } from "../enrolments/cancel-enrolment-dialog";
import { EnrolDialog } from "../enrolments/enrol-dialog";
import { usePromoteEnrolment } from "../enrolments/use-promote";
import { SessionFormDialog } from "./session-form-dialog";

// Mirrors the API state machine so only valid moves are offered. The API enforces it too.
const NEXT: Record<SessionStatus, { to: SessionStatus; label: string; destructive?: boolean }[]> = {
  DRAFT: [{ to: "OPEN", label: "Open for enrolment" }, { to: "CANCELLED", label: "Cancel session", destructive: true }],
  OPEN: [{ to: "IN_PROGRESS", label: "Mark in progress" }, { to: "COMPLETED", label: "Mark completed" }, { to: "CANCELLED", label: "Cancel session", destructive: true }],
  IN_PROGRESS: [{ to: "COMPLETED", label: "Mark completed" }, { to: "CANCELLED", label: "Cancel session", destructive: true }],
  COMPLETED: [],
  CANCELLED: [],
};

export function SessionDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const canWrite = useCan("session:write");
  const canEnrol = useCan("enrolment:write");
  const canSeeAttendance = useCan("attendance:read");
  const [editOpen, setEditOpen] = useState(false);
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<SessionStatus | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; participantName: string } | null>(null);
  const [trainerId, setTrainerId] = useState("");

  const { data: s, isLoading, error, refetch } = useQuery({
    queryKey: ["session", id],
    queryFn: () => api<Data>(`/sessions/${id}`),
  });
  const trainers = useQuery({
    queryKey: ["trainers", "options"],
    queryFn: () => api<Paged<Trainer>>("/trainers", { query: { status: "ACTIVE", pageSize: 100 } }),
    enabled: canWrite,
  });
  const promote = usePromoteEnrolment();

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["session", id] });
    void qc.invalidateQueries({ queryKey: ["sessions"] });
  };

  const changeStatus = useMutation({
    mutationFn: (status: SessionStatus) => api(`/sessions/${id}/status`, { method: "POST", body: { status } }),
    onSuccess: () => { toast.success("Session status updated"); refresh(); void qc.invalidateQueries({ queryKey: ["enrolments"] }); },
    onError: (e) => toast.error(e.message),
    onSettled: () => setPendingStatus(null),
  });
  const assign = useMutation({
    mutationFn: () => api(`/sessions/${id}/trainers`, { method: "POST", body: { trainerId } }),
    onSuccess: () => { toast.success("Trainer assigned"); setTrainerId(""); refresh(); },
    // A double-booked or on-leave trainer comes back as a 409 with a readable message.
    onError: (e) => toast.error(e.message),
  });
  const unassign = useMutation({
    mutationFn: (tid: string) => api(`/sessions/${id}/trainers/${tid}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Trainer removed"); refresh(); },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-48 w-full" /></div>;
  if (error || !s) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div role="alert" className="rounded-lg border p-10 text-center">
        <p className="font-medium">{notFound ? "Session not found" : "Could not load the session"}</p>
        <p className="text-sm text-muted-foreground">{notFound ? "It may not exist or you may not have access." : error?.message}</p>
        {!notFound && <Button className="mt-4" variant="outline" onClick={() => void refetch()}>Try again</Button>}
      </div>
    );
  }

  const editable = s.status === "DRAFT" || s.status === "OPEN";
  const assignedIds = new Set(s.assignments.map((a) => a.trainer.id));
  const freeTrainers = (trainers.data?.items ?? []).filter((t) => !assignedIds.has(t.id));
  const enrolledIds = new Set(s.enrolments.map((e) => e.participant.id));
  const target = pendingStatus ? NEXT[s.status].find((n) => n.to === pendingStatus) : null;

  return (
    <>
      <PageHeader
        title={`${s.course.name}`}
        description={`${s.reference} · ${s.course.code}${s.company ? ` · In-house for ${s.company.name}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={s.status} />
            {canWrite && editable && <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="size-4" /> Edit</Button>}
            {canWrite && NEXT[s.status].map((n) => (
              <Button key={n.to} variant={n.destructive ? "outline" : "default"} onClick={() => setPendingStatus(n.to)}>{n.label}</Button>
            ))}
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Schedule and seats</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="flex gap-2 text-sm"><CalendarClock className="mt-0.5 size-4 text-muted-foreground" />
              <div><div>{formatDateTime(s.startsAt)}</div><div className="text-muted-foreground">to {formatDateTime(s.endsAt)}</div></div>
            </div>
            <div className="flex gap-2 text-sm">
              {s.deliveryMode === "ONLINE" ? <Video className="mt-0.5 size-4 text-muted-foreground" /> : <MapPin className="mt-0.5 size-4 text-muted-foreground" />}
              <div>{s.deliveryMode === "ONLINE" ? (s.onlineUrl ?? "Online") : (s.venue ?? "Venue not set")}</div>
            </div>
            <div className="text-sm"><span className="text-muted-foreground">Seats taken: </span>{s.seatsTaken} of {s.capacity} ({s.seatsLeft} left){s.isFull && " · Full"}</div>
            <div className="text-sm"><span className="text-muted-foreground">Fee per person: </span>{formatMoney(s.course.feeSen)}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Trainers</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {s.assignments.length === 0 && <p className="text-sm text-muted-foreground">No trainer assigned yet.</p>}
            <ul className="space-y-2">
              {s.assignments.map((a) => (
                <li key={a.id} className="flex items-center justify-between text-sm">
                  <span>{a.trainer.fullName} <span className="text-xs text-muted-foreground">{a.trainer.reference}</span></span>
                  {canWrite && editable && (
                    <Button variant="ghost" size="icon" aria-label={`Remove ${a.trainer.fullName}`} disabled={unassign.isPending} onClick={() => unassign.mutate(a.trainer.id)}>
                      <X className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {canWrite && editable && (
              <div className="flex gap-2">
                <Select value={trainerId} onValueChange={setTrainerId}>
                  <SelectTrigger className="flex-1" aria-label="Trainer to assign"><SelectValue placeholder="Assign a trainer" /></SelectTrigger>
                  <SelectContent>{freeTrainers.map((t) => <SelectItem key={t.id} value={t.id}>{t.fullName}</SelectItem>)}</SelectContent>
                </Select>
                <Button disabled={!trainerId || assign.isPending} onClick={() => assign.mutate()}><Plus className="size-4" /> Add</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {(canEnrol || s.enrolments.length > 0) && (
        <Card className="mt-4">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Participants ({s.enrolments.length})</CardTitle>
            {canEnrol && s.status === "OPEN" && <Button onClick={() => setEnrolOpen(true)}><UserPlus className="size-4" /> Enrol</Button>}
          </CardHeader>
          <CardContent>
            {s.enrolments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {s.status === "DRAFT" ? "Open the session to start enrolling participants." : "Nobody is enrolled yet."}
              </p>
            ) : (
              <ul className="divide-y">
                {s.enrolments.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      <span className="font-medium">{e.participant.fullName}</span>
                      <span className="block text-xs text-muted-foreground">{e.participant.company.name} · {e.reference}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={e.status} />
                      {canEnrol && e.status === "WAITLISTED" && s.status === "OPEN" && (
                        <Button size="sm" variant="outline" disabled={promote.isPending} onClick={() => promote.mutate(e.id)}>Promote</Button>
                      )}
                      {canEnrol && e.status !== "COMPLETED" && (
                        <Button size="sm" variant="ghost" onClick={() => setCancelling({ id: e.id, participantName: e.participant.fullName })}>Cancel</Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {canSeeAttendance && (s.status === "IN_PROGRESS" || s.status === "COMPLETED") && <AttendancePanel sessionId={s.id} completed={s.status === "COMPLETED"} />}

      <SessionFormDialog open={editOpen} onOpenChange={setEditOpen} session={s} />
      <EnrolDialog open={enrolOpen} onOpenChange={setEnrolOpen} sessionId={s.id} companyId={s.companyId} seatsLeft={s.seatsLeft} alreadyEnrolled={enrolledIds} />
      <CancelEnrolmentDialog enrolment={cancelling} onClose={() => setCancelling(null)} />
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => !o && setPendingStatus(null)}
        title={target ? `${target.label}?` : ""}
        description={
          pendingStatus === "CANCELLED"
            ? "All enrolments for this session will be cancelled. This cannot be undone."
            : pendingStatus === "COMPLETED"
              ? "Completed sessions are final. Seat-holding enrolments become completed."
              : "You can still edit details only while the session is a draft or open."
        }
        confirmLabel={target?.label ?? "Confirm"}
        destructive={pendingStatus === "CANCELLED"}
        pending={changeStatus.isPending}
        onConfirm={() => pendingStatus && changeStatus.mutate(pendingStatus)}
      />
    </>
  );
}
