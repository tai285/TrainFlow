"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { EnrolmentRow, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { CancelEnrolmentDialog } from "./cancel-enrolment-dialog";
import { usePromoteEnrolment } from "./use-promote";

export function EnrolmentsTable() {
  const canWrite = useCan("enrolment:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<{ id: string; participantName: string } | null>(null);
  const promote = usePromoteEnrolment();

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["enrolments", params],
    queryFn: () => api<Paged<EnrolmentRow>>("/enrolments", { query: params }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<EnrolmentRow, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      { header: "Participant", cell: ({ row }) => <span className="font-medium">{row.original.participant.fullName}</span> },
      { header: "Company", cell: ({ row }) => row.original.participant.company.name },
      {
        header: "Session",
        cell: ({ row }) => (
          <Link href={`/sessions/${row.original.session.id}`} className="hover:underline">
            {row.original.session.course.name}
            <span className="block text-xs text-muted-foreground">{row.original.session.reference} · {formatDateTime(row.original.session.startsAt)}</span>
          </Link>
        ),
      },
      { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const e = row.original;
          const canCancel = e.status === "CONFIRMED" || e.status === "WAITLISTED";
          if (!canWrite || (!canCancel)) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${e.reference}`}><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {e.status === "WAITLISTED" && <DropdownMenuItem onSelect={() => promote.mutate(e.id)}>Promote to confirmed</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setCancelling({ id: e.id, participantName: e.participant.fullName })}>Cancel enrolment</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canWrite, promote],
  );

  return (
    <>
      <PageHeader title="Enrolments" description="Who is registered for which session. Enrol people from a session's page." />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search enrolments" placeholder="Search participant or reference" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-44" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="CONFIRMED">Confirmed</SelectItem>
            <SelectItem value="WAITLISTED">Waitlisted</SelectItem>
            <SelectItem value="CANCELLED">Cancelled</SelectItem>
            <SelectItem value="COMPLETED">Completed</SelectItem>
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
        emptyTitle={search || status !== "ALL" ? "No enrolments match your filters" : "No enrolments yet"}
        emptyHint={!search ? "Open a session and enrol participants from its page." : undefined}
      />
      <CancelEnrolmentDialog enrolment={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}
