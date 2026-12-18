"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "@/components/data-table";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/use-debounce";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import type { CertificateRow, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";

export function CertificatesTable() {
  const canWrite = useCan("certificate:write");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState<CertificateRow | null>(null);

  const params = { search, status: status === "ALL" ? undefined : status, page, pageSize: 10 };
  const query = useQuery({
    queryKey: ["certificates", params],
    queryFn: () => api<Paged<CertificateRow>>("/certificates", { query: params }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<CertificateRow, unknown>[]>(
    () => [
      { header: "Ref", cell: ({ row }) => <span className="font-mono text-xs">{row.original.reference}</span> },
      { header: "Participant", cell: ({ row }) => <div><span className="font-medium">{row.original.participantName}</span><span className="block text-xs text-muted-foreground">{row.original.companyName}</span></div> },
      { header: "Course", cell: ({ row }) => row.original.courseName },
      { header: "Training date", cell: ({ row }) => formatDate(row.original.sessionStart) },
      { header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      {
        header: () => <span className="sr-only">Actions</span>,
        id: "actions",
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {row.original.status === "ISSUED" && (
              <Button asChild variant="ghost" size="sm">
                <a href={`/api/v1/certificates/${row.original.id}/pdf`} aria-label={`Download certificate ${row.original.reference}`}><Download className="size-4" /> PDF</a>
              </Button>
            )}
            {canWrite && row.original.status === "ISSUED" && (
              <Button variant="ghost" size="sm" onClick={() => setRevoking(row.original)}>Revoke</Button>
            )}
          </div>
        ),
      },
    ],
    [canWrite],
  );

  return (
    <>
      <PageHeader title="Certificates" description="Issued after a session is completed. Anyone can verify a certificate with its code." />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="Search certificates" placeholder="Search reference, name or course" className="pl-8" value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-44" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="ISSUED">Issued</SelectItem>
            <SelectItem value="REVOKED">Revoked</SelectItem>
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
        emptyTitle={search || status !== "ALL" ? "No certificates match your filters" : "No certificates yet"}
        emptyHint={!search ? "Complete a session, mark attendance, then issue certificates from the session page." : undefined}
      />
      <Dialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)}>
        <DialogContent>{revoking && <RevokeBody cert={revoking} onClose={() => setRevoking(null)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function RevokeBody({ cert, onClose }: { cert: CertificateRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const tooShort = reason.trim().length < 3;
  const run = useMutation({
    mutationFn: () => api(`/certificates/${cert.id}/revoke`, { method: "POST", body: { reason } }),
    onSuccess: () => { toast.success(`Revoked ${cert.reference}`); void qc.invalidateQueries({ queryKey: ["certificates"] }); onClose(); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <>
      <DialogHeader>
        <DialogTitle>Revoke {cert.reference}?</DialogTitle>
        <DialogDescription>Verification will show it as no longer valid. The record is kept and this cannot be undone.</DialogDescription>
      </DialogHeader>
      <Field id="revoke-reason" label="Reason" required error={touched && tooShort ? "Give a reason (at least 3 characters)" : undefined}>
        <Textarea id="revoke-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>Back</Button>
        <Button variant="destructive" disabled={run.isPending} onClick={() => (tooShort ? setTouched(true) : run.mutate())}>
          {run.isPending ? "Saving…" : "Revoke"}
        </Button>
      </DialogFooter>
    </>
  );
}
