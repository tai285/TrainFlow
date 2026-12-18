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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDate, formatMoney } from "@/lib/format";
import type { InvoiceRow, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { InvoiceFormDialog } from "./invoice-form-dialog";

export function InvoicesTable() {
  const router = useRouter();
  const canWrite = useCan("invoice:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);

  const params = {
    search, page, pageSize: 10,
    status: status === "ALL" || status === "OVERDUE" ? undefined : status,
    overdue: status === "OVERDUE" ? "true" : undefined,
  };
  const query = useQuery({
    queryKey: ["invoices", params],
    queryFn: () => api<Paged<InvoiceRow>>("/invoices", { query: params }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<InvoiceRow, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <Link href={`/finance/${row.original.id}`} className="font-mono text-xs hover:underline">{row.original.reference}</Link> },
      { header: "Company", cell: ({ row }) => <span className="font-medium">{row.original.company.name}</span> },
      { header: "Total", cell: ({ row }) => formatMoney(row.original.totalSen) },
      { header: "Balance", cell: ({ row }) => formatMoney(row.original.balanceSen) },
      { header: "Due", cell: ({ row }) => (row.original.dueDate ? formatDate(row.original.dueDate) : "-") },
      {
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1">
            <StatusBadge status={row.original.status} />
            {row.original.isOverdue && <Badge variant="destructive">Overdue</Badge>}
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Finance"
        description="Invoices and payments. Amounts are stored in sen and never edited after issue."
        actions={canWrite && <Button onClick={() => setFormOpen(true)}><Plus className="size-4" /> New invoice</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search invoices" placeholder="Search reference or company" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-48" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="DRAFT">Draft</SelectItem>
            <SelectItem value="ISSUED">Issued</SelectItem>
            <SelectItem value="PARTIALLY_PAID">Part paid</SelectItem>
            <SelectItem value="PAID">Paid</SelectItem>
            <SelectItem value="VOID">Void</SelectItem>
            <SelectItem value="OVERDUE">Overdue</SelectItem>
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
        emptyTitle={search || status !== "ALL" ? "No invoices match your filters" : "No invoices yet"}
        emptyHint={canWrite && !search ? "Create an invoice for a company, or bill a whole session in one step." : undefined}
      />
      <InvoiceFormDialog open={formOpen} onOpenChange={setFormOpen} onSaved={(id) => router.push(`/finance/${id}`)} />
    </>
  );
}
