"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { AttendanceRoster, AttendanceStatus } from "@/lib/types";
import { useCan } from "@/lib/user-context";

const OPTIONS: { value: AttendanceStatus; label: string }[] = [
  { value: "PRESENT", label: "Present" },
  { value: "LATE", label: "Late" },
  { value: "ABSENT", label: "Absent" },
  { value: "EXCUSED", label: "Excused" },
];

type Draft = Record<string, { status: AttendanceStatus | null; note: string }>;

function IssueCertificates({ sessionId }: { sessionId: string }) {
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: () => api<{ issued: number; alreadyIssued: number; notEligible: number }>(`/sessions/${sessionId}/certificates`, { method: "POST" }),
    onSuccess: (r) => {
      toast.success(`${r.issued} issued, ${r.alreadyIssued} already had one, ${r.notEligible} not eligible`);
      void qc.invalidateQueries({ queryKey: ["certificates"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Button variant="outline" size="sm" disabled={run.isPending} onClick={() => run.mutate()}>
      {run.isPending ? "Issuing…" : "Issue certificates"}
    </Button>
  );
}

export function AttendancePanel({ sessionId, completed }: { sessionId: string; completed: boolean }) {
  const canIssue = useCan("certificate:write") && completed;
  const { data, isLoading, error } = useQuery({
    queryKey: ["attendance", sessionId],
    queryFn: () => api<AttendanceRoster>(`/sessions/${sessionId}/attendance`),
  });
  return (
    <Card className="mt-4">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Attendance</CardTitle>
        {canIssue && <IssueCertificates sessionId={sessionId} />}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">{error.message}</p>
        ) : data!.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No confirmed participants to mark.</p>
        ) : (
          // Keyed by the saved data so the editable copy resets after every save.
          <RosterEditor key={JSON.stringify(data!.items.map((i) => [i.id, i.attendance?.status, i.attendance?.note]))} sessionId={sessionId} roster={data!} />
        )}
      </CardContent>
    </Card>
  );
}

function RosterEditor({ sessionId, roster }: { sessionId: string; roster: AttendanceRoster }) {
  const qc = useQueryClient();
  const canMark = useCan("attendance:write") && roster.canMark;
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(roster.items.map((i) => [i.id, { status: i.attendance?.status ?? null, note: i.attendance?.note ?? "" }])),
  );

  const changed = roster.items.filter((i) => {
    const d = draft[i.id];
    return d.status !== null && (d.status !== (i.attendance?.status ?? null) || d.note !== (i.attendance?.note ?? ""));
  });

  const save = useMutation({
    mutationFn: () =>
      api<{ changed: number }>(`/sessions/${sessionId}/attendance`, {
        method: "PUT",
        body: { records: changed.map((i) => ({ enrolmentId: i.id, status: draft[i.id].status, note: draft[i.id].note || null })) },
      }),
    onSuccess: (r) => {
      toast.success(`Attendance saved (${r.changed} updated)`);
      void qc.invalidateQueries({ queryKey: ["attendance", sessionId] });
    },
    onError: (e) => toast.error(e.message),
  });

  const set = (id: string, patch: Partial<Draft[string]>) => setDraft((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  const unmarked = roster.items.filter((i) => draft[i.id].status === null).length;

  return (
    <div className="space-y-3">
      {!roster.canMark && (
        <p className="rounded-md bg-muted p-2 text-sm text-muted-foreground">
          Attendance opens when the session is started. Set the session to In progress first.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{roster.summary.marked} of {roster.summary.total} marked</span>
        {canMark && (
          <Button variant="outline" size="sm" onClick={() => setDraft((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { ...v, status: v.status ?? "PRESENT" }])))} disabled={unmarked === 0}>
            Mark remaining present
          </Button>
        )}
      </div>
      <ul className="divide-y">
        {roster.items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-40">
              <p className="font-medium">{i.participant.fullName}</p>
              <p className="text-xs text-muted-foreground">
                {i.participant.company.name}
                {i.attendance && ` · marked by ${i.attendance.markedBy.fullName}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label={`Attendance for ${i.participant.fullName}`} className="flex overflow-hidden rounded-md border">
                {OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    disabled={!canMark}
                    aria-pressed={draft[i.id].status === o.value}
                    onClick={() => set(i.id, { status: o.value })}
                    className={cn(
                      "px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed",
                      draft[i.id].status === o.value ? "bg-primary text-primary-foreground" : "hover:bg-muted disabled:hover:bg-transparent",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <Input aria-label={`Note for ${i.participant.fullName}`} placeholder="Note" className="h-8 w-36" maxLength={500}
                disabled={!canMark} value={draft[i.id].note} onChange={(e) => set(i.id, { note: e.target.value })} />
            </div>
          </li>
        ))}
      </ul>
      {canMark && (
        <div className="flex justify-end">
          <Button disabled={changed.length === 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : `Save attendance${changed.length ? ` (${changed.length})` : ""}`}
          </Button>
        </div>
      )}
    </div>
  );
}
