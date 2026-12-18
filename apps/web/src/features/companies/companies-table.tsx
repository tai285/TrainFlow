"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import type { Company, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { CompanyFormDialog } from "./company-form-dialog";
import { CompanyStatusBadge } from "./company-status-badge";
import { useCompanyStatusMutation } from "./use-company-actions";

export function CompaniesTable() {
  const canWrite = useCan("company:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "ARCHIVED">("ACTIVE");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [archiving, setArchiving] = useState<Company | null>(null);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["companies", params],
    queryFn: () => api<Paged<Company>>("/companies", { query: params }),
    placeholderData: keepPreviousData, // keep showing the old page while the next one loads
  });

  const statusMutation = useCompanyStatusMutation(() => setArchiving(null));

  const columns = useMemo<ColumnDef<Company, unknown>[]>(
    () => [
      { header: "Ref", accessorKey: "reference", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      {
        header: "Company",
        cell: ({ row }) => (
          <Link href={`/companies/${row.original.id}`} className="font-medium hover:underline">{row.original.name}</Link>
        ),
      },
      { header: "Registration no.", cell: ({ row }) => row.original.registrationNo ?? <span className="text-muted-foreground">-</span> },
      { header: "Industry", cell: ({ row }) => row.original.industry ?? <span className="text-muted-foreground">-</span> },
      { header: "Status", cell: ({ row }) => <CompanyStatusBadge status={row.original.status} /> },
      { header: "Created", cell: ({ row }) => formatDate(row.original.createdAt) },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const c = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${c.name}`}><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><Link href={`/companies/${c.id}`}>View details</Link></DropdownMenuItem>
                {canWrite && c.status === "ACTIVE" && (
                  <>
                    <DropdownMenuItem onSelect={() => { setEditing(c); setFormOpen(true); }}>Edit</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setArchiving(c)}>Archive</DropdownMenuItem>
                  </>
                )}
                {canWrite && c.status === "ARCHIVED" && (
                  <DropdownMenuItem onSelect={() => statusMutation.mutate({ id: c.id, action: "restore" })}>Restore</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canWrite, statusMutation],
  );

  return (
    <>
      <PageHeader
        title="Companies"
        description="Client organisations that buy training."
        actions={
          canWrite && (
            <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="size-4" /> New company
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            aria-label="Search companies"
            placeholder="Search name, reference or registration no."
            className="pl-8"
            value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
          />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v as typeof status); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ACTIVE">Active</SelectItem>
            <SelectItem value="ARCHIVED">Archived</SelectItem>
            <SelectItem value="ALL">All statuses</SelectItem>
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
        emptyTitle={search ? "No companies match your search" : "No companies yet"}
        emptyHint={search ? "Try a different name, reference or registration number." : canWrite ? "Create the first company to get started." : undefined}
      />

      <CompanyFormDialog open={formOpen} onOpenChange={setFormOpen} company={editing} />

      <ConfirmDialog
        open={!!archiving}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving?.name ?? "company"}?`}
        description="Archived companies cannot enrol new participants or be edited. All history is kept and you can restore the company later."
        confirmLabel="Archive"
        destructive
        pending={statusMutation.isPending}
        onConfirm={() => archiving && statusMutation.mutate({ id: archiving.id, action: "archive" })}
      />
    </>
  );
}
