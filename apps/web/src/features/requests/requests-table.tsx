"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDate, formatMoney } from "@/lib/format";
import type { Paged, TrainingRequestRow } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { RequestFormDialog } from "./request-form-dialog";

export function RequestsTable() {
  const router = useRouter();
  const canWrite = useCan("request:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["requests", params],
    queryFn: () => api<Paged<TrainingRequestRow>>("/training-requests", { query: params }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<TrainingRequestRow, unknown>[]>(
    () => [
      {
        header: "Ref",
        cell: ({ row }) => <Link href={`/requests/${row.original.id}`} className="font-mono text-xs hover:underline">{row.original.reference}</Link>,
      },
      { header: "Company", cell: ({ row }) => <span className="font-medium">{row.original.company.name}</span> },
      { header: "Topic", cell: ({ row }) => row.original.topic },
      { header: "People", cell: ({ row }) => row.original.participantCount },
      { header: "Est. fee", cell: ({ row }) => (row.original.estimatedFeeSen === null ? <span className="text-muted-foreground">-</span> : formatMoney(row.original.estimatedFeeSen)) },
      {
        header: "Status",
        cell: ({ row }) => (
          <div>
            <StatusBadge status={row.original.status} />
            {row.original.currentStep && <span className="mt-1 block text-xs text-muted-foreground">{row.original.currentStep.name}</span>}
          </div>
        ),
      },
      { header: "Created", cell: ({ row }) => formatDate(row.original.createdAt) },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Training requests"
        description="Client requests for training, from draft through approval."
        actions={canWrite && <Button onClick={() => setFormOpen(true)}><Plus className="size-4" /> New request</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search requests" placeholder="Search reference, topic or company" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-48" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="DRAFT">Draft</SelectItem>
            <SelectItem value="SUBMITTED">Awaiting approval</SelectItem>
            <SelectItem value="APPROVED">Approved</SelectItem>
            <SelectItem value="REJECTED">Rejected</SelectItem>
            <SelectItem value="CANCELLED">Cancelled</SelectItem>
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
        emptyTitle={search || status !== "ALL" ? "No requests match your filters" : "No training requests yet"}
        emptyHint={canWrite && !search ? "Record the first client request to start the approval flow." : undefined}
      />
      <RequestFormDialog open={formOpen} onOpenChange={setFormOpen} onSaved={(id) => router.push(`/requests/${id}`)} />
    </>
  );
}
