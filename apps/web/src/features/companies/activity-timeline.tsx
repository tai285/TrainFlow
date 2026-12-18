"use client";

import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { AuditEntry } from "@/lib/types";

const LABELS: Record<string, string> = {
  CREATE: "Company created",
  UPDATE: "Details updated",
  ARCHIVE: "Company archived",
  RESTORE: "Company restored",
  CONTACT_ADDED: "Contact added",
  CONTACT_UPDATED: "Contact updated",
  CONTACT_REMOVED: "Contact removed",
};

const FIELD_NAMES: Record<string, string> = {
  name: "Name", registrationNo: "Registration no.", industry: "Industry", email: "Email",
  phone: "Phone", address: "Address", status: "Status", jobTitle: "Job title", isPrimary: "Primary",
};

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "empty" : String(v));

// Turn a before/after snapshot pair into short human-readable lines.
function describe(e: AuditEntry): string[] {
  const after = e.after ?? {};
  const before = e.before ?? {};
  if (e.action === "UPDATE" || e.action === "CONTACT_UPDATED") {
    return Object.keys(FIELD_NAMES)
      .filter((k) => k in after && show(before[k]) !== show(after[k]))
      .map((k) => `${FIELD_NAMES[k]}: ${show(before[k])} → ${show(after[k])}`);
  }
  if (e.action === "CONTACT_ADDED") return [String(after.name ?? "")];
  if (e.action === "CONTACT_REMOVED") return [String(before.name ?? "")];
  return [];
}

export function ActivityTimeline({ companyId }: { companyId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["company-history", companyId],
    queryFn: () => api<AuditEntry[]>(`/companies/${companyId}/history`),
  });

  if (isLoading) return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>;
  if (!data || data.length === 0) {
    return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  }

  return (
    <ol className="space-y-4">
      {data.map((e) => (
        <li key={e.id} className="flex gap-3">
          <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 text-sm">
            <p className="font-medium">{LABELS[e.action] ?? e.action}</p>
            {describe(e).map((line, i) => (
              <p key={i} className="break-words text-muted-foreground">{line}</p>
            ))}
            <p className="text-xs text-muted-foreground">
              {e.user ? `${e.user.fullName}` : "System"} · {formatDateTime(e.createdAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
