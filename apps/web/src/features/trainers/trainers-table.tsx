"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatMoney } from "@/lib/format";
import type { Paged, Trainer } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { TrainerFormDialog } from "./trainer-form-dialog";

export function TrainersTable() {
  const qc = useQueryClient();
  const canWrite = useCan("trainer:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ACTIVE");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Trainer | null>(null);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["trainers", params],
    queryFn: () => api<Paged<Trainer>>("/trainers", { query: params }),
    placeholderData: keepPreviousData,
  });

  const toggle = useMutation({
    mutationFn: (t: Trainer) =>
      api<Trainer>(`/trainers/${t.id}`, { method: "PATCH", body: { status: t.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" } }),
    onSuccess: (t) => {
      toast.success(`${t.fullName} is now ${t.status === "ACTIVE" ? "active" : "inactive"}`);
      void qc.invalidateQueries({ queryKey: ["trainers"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const columns = useMemo<ColumnDef<Trainer, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      { header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.fullName}</span> },
      { header: "Email", cell: ({ row }) => row.original.email },
      {
        header: "Expertise",
        cell: ({ row }) =>
          row.original.expertise.length ? (
            <div className="flex flex-wrap gap-1">
              {row.original.expertise.map((e) => <Badge key={e} variant="outline">{e}</Badge>)}
            </div>
          ) : <span className="text-muted-foreground">-</span>,
      },
      { header: "Daily rate", cell: ({ row }) => formatMoney(row.original.dailyRateSen) },
      {
        header: "Status",
        cell: ({ row }) =>
          row.original.status === "ACTIVE" ? (
            <Badge className="bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-400">Active</Badge>
          ) : (
            <Badge variant="secondary">Inactive</Badge>
          ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) =>
          canWrite ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${row.original.fullName}`}><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => { setEditing(row.original); setFormOpen(true); }}>Edit</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => toggle.mutate(row.original)}>
                  {row.original.status === "ACTIVE" ? "Mark inactive" : "Mark active"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null,
      },
    ],
    [canWrite, toggle],
  );

  return (
    <>
      <PageHeader
        title="Trainers"
        description="Facilitators who deliver training sessions."
        actions={canWrite && <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> New trainer</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search trainers" placeholder="Search name, email, expertise or reference" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v as typeof status); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ACTIVE">Active</SelectItem>
            <SelectItem value="INACTIVE">Inactive</SelectItem>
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
        emptyTitle={search ? "No trainers match your search" : "No trainers yet"}
        emptyHint={canWrite && !search ? "Add the first trainer to start scheduling." : undefined}
      />
      <TrainerFormDialog open={formOpen} onOpenChange={setFormOpen} trainer={editing} />
    </>
  );
}
