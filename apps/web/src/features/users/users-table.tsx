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
import { formatDate } from "@/lib/format";
import type { Paged } from "@/lib/types";
import { useCurrentUser } from "@/lib/user-context";
import { ROLE_OPTIONS, roleLabel, type UserRow } from "./roles";
import { TempPasswordDialog } from "./temp-password-dialog";
import { UserFormDialog } from "./user-form-dialog";

type Pending = { kind: "deactivate" | "reset"; user: UserRow } | null;

export function UsersTable() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [role, setRole] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [secret, setSecret] = useState<{ name: string; email?: string; password: string } | null>(null);

  const params = { search, role: role === "ALL" ? undefined : role, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["users", params],
    queryFn: () => api<Paged<UserRow>>("/users", { query: params }),
    placeholderData: keepPreviousData,
  });

  const done = () => { void qc.invalidateQueries({ queryKey: ["users"] }); setPending(null); };
  const activate = useMutation({
    mutationFn: (u: UserRow) => api<UserRow>(`/users/${u.id}/activate`, { method: "POST" }),
    onSuccess: (u) => { toast.success(`${u.fullName} can sign in again`); done(); },
    onError: (e) => toast.error(e.message),
  });
  const deactivate = useMutation({
    mutationFn: (u: UserRow) => api<UserRow>(`/users/${u.id}/deactivate`, { method: "POST" }),
    onSuccess: (u) => { toast.success(`${u.fullName} is deactivated and signed out`); done(); },
    onError: (e) => { toast.error(e.message); setPending(null); },
  });
  const reset = useMutation({
    mutationFn: (u: UserRow) => api<{ temporaryPassword: string }>(`/users/${u.id}/reset-password`, { method: "POST" }),
    onSuccess: (r, u) => { done(); setSecret({ name: u.fullName, email: u.email, password: r.temporaryPassword }); },
    onError: (e) => { toast.error(e.message); setPending(null); },
  });

  const columns = useMemo<ColumnDef<UserRow, unknown>[]>(
    () => [
      { header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.fullName}{row.original.id === me.id && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</span> },
      { header: "Email", cell: ({ row }) => row.original.email },
      { header: "Role", cell: ({ row }) => <Badge variant="outline">{roleLabel(row.original.role)}</Badge> },
      {
        header: "Status",
        cell: ({ row }) => row.original.isActive
          ? <Badge className="bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-400">Active</Badge>
          : <Badge variant="secondary">Deactivated</Badge>,
      },
      { header: "Created", cell: ({ row }) => formatDate(row.original.createdAt) },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const u = row.original;
          // Admins cannot manage super admins; the API enforces it, the menu just hides what would fail.
          if (u.role === "SUPER_ADMIN" && me.role !== "SUPER_ADMIN") return null;
          const self = u.id === me.id;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${u.fullName}`}><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => { setEditing(u); setFormOpen(true); }}>Edit</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPending({ kind: "reset", user: u })}>Reset password</DropdownMenuItem>
                {u.isActive
                  ? !self && <DropdownMenuItem onSelect={() => setPending({ kind: "deactivate", user: u })}>Deactivate</DropdownMenuItem>
                  : <DropdownMenuItem onSelect={() => activate.mutate(u)}>Activate</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [me.id, me.role, activate],
  );

  return (
    <>
      <PageHeader
        title="Users"
        description="Who can sign in, and what they can do. Deactivating someone signs them out at once."
        actions={<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> New user</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search users" placeholder="Search name or email" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={role} onValueChange={(v) => { setRole(v); setPage(1); }}>
          <SelectTrigger className="w-48" aria-label="Filter by role"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All roles</SelectItem>
            {ROLE_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Deactivated</SelectItem>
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
        emptyTitle={search || role !== "ALL" || status !== "ALL" ? "No users match your filters" : "No users"}
      />
      <UserFormDialog
        open={formOpen} onOpenChange={setFormOpen} user={editing}
        onCreated={(u) => setSecret({ name: u.fullName, email: u.email, password: u.temporaryPassword })}
      />
      <ConfirmDialog
        open={!!pending} onOpenChange={(o) => !o && setPending(null)} destructive
        title={pending?.kind === "reset" ? `Reset password for ${pending.user.fullName}?` : `Deactivate ${pending?.user.fullName}?`}
        description={pending?.kind === "reset"
          ? "Their current password stops working and they are signed out everywhere. You will see a new temporary password once."
          : "They are signed out everywhere and cannot sign in until you activate them again. Their records are kept."}
        confirmLabel={pending?.kind === "reset" ? "Reset password" : "Deactivate"}
        pending={reset.isPending || deactivate.isPending}
        onConfirm={() => pending && (pending.kind === "reset" ? reset.mutate(pending.user) : deactivate.mutate(pending.user))}
      />
      <TempPasswordDialog value={secret} onClose={() => setSecret(null)} />
    </>
  );
}
