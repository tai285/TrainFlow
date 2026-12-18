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
import type { Paged, Participant } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { ParticipantFormDialog } from "./participant-form-dialog";

export function ParticipantsTable() {
  const qc = useQueryClient();
  const canWrite = useCan("participant:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ACTIVE");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Participant | null>(null);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["participants", params],
    queryFn: () => api<Paged<Participant>>("/participants", { query: params }),
    placeholderData: keepPreviousData,
  });

  const toggle = useMutation({
    mutationFn: (p: Participant) =>
      api<Participant>(`/participants/${p.id}`, { method: "PATCH", body: { status: p.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" } }),
    onSuccess: (p) => {
      toast.success(`${p.fullName} is now ${p.status === "ACTIVE" ? "active" : "inactive"}`);
      void qc.invalidateQueries({ queryKey: ["participants"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const columns = useMemo<ColumnDef<Participant, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      { header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.fullName}</span> },
      { header: "Company", cell: ({ row }) => row.original.company?.name ?? "-" },
      { header: "Email", cell: ({ row }) => row.original.email ?? <span className="text-muted-foreground">-</span> },
      { header: "Job title", cell: ({ row }) => row.original.jobTitle ?? <span className="text-muted-foreground">-</span> },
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
        title="Participants"
        description="People who attend training for client companies."
        actions={canWrite && <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> New participant</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search participants" placeholder="Search name, email or reference" className="pl-8" value={searchInput}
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
        emptyTitle={search ? "No participants match your search" : "No participants yet"}
        emptyHint={canWrite && !search ? "Create the first participant to get started." : undefined}
      />
      <ParticipantFormDialog open={formOpen} onOpenChange={setFormOpen} participant={editing} />
    </>
  );
}
