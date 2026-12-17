"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { Paged, SessionRow } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { SessionFormDialog } from "./session-form-dialog";

export function SessionsTable() {
  const canWrite = useCan("session:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);

  const params = { search, status: status === "ALL" ? undefined : status, order: "desc", page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["sessions", params],
    queryFn: () => api<Paged<SessionRow>>("/sessions", { query: params }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<SessionRow, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      {
        header: "Course",
        cell: ({ row }) => (
          <Link href={`/sessions/${row.original.id}`} className="font-medium hover:underline">{row.original.course.name}</Link>
        ),
      },
      { header: "Starts", cell: ({ row }) => formatDateTime(row.original.startsAt) },
      { header: "Trainer", cell: ({ row }) => row.original.trainers.map((t) => t.fullName).join(", ") || <span className="text-muted-foreground">Unassigned</span> },
      {
        header: "Seats",
        cell: ({ row }) => (
          <span>
            {row.original.seatsTaken}/{row.original.capacity}
            {row.original.waitlisted > 0 && <span className="ml-1 text-xs text-muted-foreground">(+{row.original.waitlisted} waiting)</span>}
          </span>
        ),
      },
      { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Training sessions"
        description="Scheduled runs of a course: dates, trainers and seats."
        actions={canWrite && <Button onClick={() => setFormOpen(true)}><Plus className="size-4" /> New session</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search sessions" placeholder="Search reference or venue" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-44" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {["DRAFT", "OPEN", "IN_PROGRESS", "COMPLETED", "CANCELLED"].map((s) => (
              <SelectItem key={s} value={s}>{s === "IN_PROGRESS" ? "In progress" : s.charAt(0) + s.slice(1).toLowerCase()}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        onPageChange={setPage}
        emptyTitle={search || status !== "ALL" ? "No sessions match your filters" : "No sessions yet"}
        emptyHint={canWrite && !search ? "Schedule the first session for a course." : undefined}
      />
      <SessionFormDialog open={formOpen} onOpenChange={setFormOpen} />
    </>
  );
}
