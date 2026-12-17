"use client";

import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { AuditEntry } from "@/lib/types";

const LABELS: Record<string, string> = {
  CREATE: "Request created",
  UPDATE: "Draft edited",
  SUBMIT: "Submitted for approval",
  APPROVE: "Step approved",
  REJECT: "Request rejected",
  CANCEL: "Request cancelled",
  SCHEDULE: "Session created",
};

function lines(e: AuditEntry): string[] {
  const a = e.after ?? {};
  if (e.action === "APPROVE" || e.action === "REJECT") {
    return [String(a.step ?? ""), ...(a.comment ? [`"${String(a.comment)}"`] : [])].filter(Boolean);
  }
  if (e.action === "SCHEDULE" && a.session) return [`Session ${String(a.session)}`];
  if (e.action === "CANCEL" && a.reason) return [`Reason: ${String(a.reason)}`];
  if (e.action === "SUBMIT" && Array.isArray(a.steps)) return [`Chain: ${(a.steps as string[]).join(" → ")}`];
  return [];
}

export function RequestHistory({ requestId }: { requestId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["request-history", requestId],
    queryFn: () => api<AuditEntry[]>(`/training-requests/${requestId}/history`),
  });
  if (isLoading) return <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>;
  if (!data?.length) return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  return (
    <ol className="space-y-4">
      {data.map((e) => (
        <li key={e.id} className="flex gap-3">
          <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 text-sm">
            <p className="font-medium">{LABELS[e.action] ?? e.action}</p>
            {lines(e).map((l, i) => <p key={i} className="break-words text-muted-foreground">{l}</p>)}
            <p className="text-xs text-muted-foreground">{e.user?.fullName ?? "System"} · {formatDateTime(e.createdAt)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
