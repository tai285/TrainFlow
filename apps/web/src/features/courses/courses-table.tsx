"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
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
import type { Course, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { CourseFormDialog } from "./course-form-dialog";

export function CoursesTable() {
  const qc = useQueryClient();
  const canWrite = useCan("course:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "ARCHIVED">("ACTIVE");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Course | null>(null);
  const [archiving, setArchiving] = useState<Course | null>(null);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["courses", params],
    queryFn: () => api<Paged<Course>>("/courses", { query: params }),
    placeholderData: keepPreviousData,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "archive" | "restore" }) => api<Course>(`/courses/${id}/${action}`, { method: "POST" }),
    onSuccess: (c) => {
      toast.success(c.status === "ARCHIVED" ? `Archived ${c.name}` : `Restored ${c.name}`);
      void qc.invalidateQueries({ queryKey: ["courses"] });
      setArchiving(null);
    },
    onError: (e) => { toast.error(e.message); setArchiving(null); },
  });

  const columns = useMemo<ColumnDef<Course, unknown>[]>(
    () => [
      { header: "Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span> },
      { header: "Course", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
      { header: "Category", cell: ({ row }) => row.original.category?.name ?? "-" },
      { header: "Days", cell: ({ row }) => row.original.durationDays },
      { header: "Fee / person", cell: ({ row }) => formatMoney(row.original.feeSen) },
      { header: "Seats", cell: ({ row }) => `${row.original.minParticipants}-${row.original.maxParticipants}` },
      {
        header: "Status",
        cell: ({ row }) =>
          row.original.status === "ACTIVE" ? (
            <Badge className="bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-400">Active</Badge>
          ) : (
            <Badge variant="secondary">Archived</Badge>
          ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const c = row.original;
          if (!canWrite) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${c.name}`}><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {c.status === "ACTIVE" ? (
                  <>
                    <DropdownMenuItem onSelect={() => { setEditing(c); setFormOpen(true); }}>Edit</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setArchiving(c)}>Archive</DropdownMenuItem>
                  </>
                ) : (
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
        title="Courses"
        description="The training catalogue: fees, duration and seat limits."
        actions={canWrite && <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> New course</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search courses" placeholder="Search name, code or reference" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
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
        emptyTitle={search ? "No courses match your search" : "No courses yet"}
        emptyHint={canWrite && !search ? "Create the first course to build the catalogue." : undefined}
      />
      <CourseFormDialog open={formOpen} onOpenChange={setFormOpen} course={editing} />
      <ConfirmDialog
        open={!!archiving}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={`Archive ${archiving?.name ?? "course"}?`}
        description="Archived courses cannot get new sessions. Existing sessions and history are kept, and you can restore the course later."
        confirmLabel="Archive"
        destructive
        pending={statusMutation.isPending}
        onConfirm={() => archiving && statusMutation.mutate({ id: archiving.id, action: "archive" })}
      />
    </>
  );
}
