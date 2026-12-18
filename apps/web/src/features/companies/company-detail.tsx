"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, MapPin, Pencil, Phone, Plus, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import type { CompanyContact, CompanyDetail as CompanyDetailData } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { ActivityTimeline } from "./activity-timeline";
import { CompanyFormDialog } from "./company-form-dialog";
import { CompanyStatusBadge } from "./company-status-badge";
import { ContactFormDialog } from "./contact-form-dialog";
import { useCompanyStatusMutation } from "./use-company-actions";

const dash = <span className="text-muted-foreground">-</span>;

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

export function CompanyDetail({ id }: { id: string }) {
  const canWrite = useCan("company:write");
  const qc = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<CompanyContact | null>(null);
  const [removing, setRemoving] = useState<CompanyContact | null>(null);

  const { data: company, isLoading, error, refetch } = useQuery({
    queryKey: ["company", id],
    queryFn: () => api<CompanyDetailData>(`/companies/${id}`),
  });

  const statusMutation = useCompanyStatusMutation(() => setArchiveOpen(false));

  const removeContact = useMutation({
    mutationFn: (c: CompanyContact) => api(`/companies/${id}/contacts/${c.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Contact removed");
      void qc.invalidateQueries({ queryKey: ["company", id] });
      void qc.invalidateQueries({ queryKey: ["company-history", id] });
      setRemoving(null);
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (error || !company) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div role="alert" className="mx-auto max-w-md rounded-lg border p-10 text-center">
        <p className="font-medium">{notFound ? "Company not found" : "Could not load company"}</p>
        <p className="mt-1 text-sm text-muted-foreground">{error?.message}</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="outline" asChild><Link href="/companies">Back to companies</Link></Button>
          {!notFound && <Button onClick={() => void refetch()}>Try again</Button>}
        </div>
      </div>
    );
  }

  const archived = company.status === "ARCHIVED";

  return (
    <>
      <PageHeader
        title={company.name}
        description={`${company.reference} · created ${formatDate(company.createdAt)}`}
        actions={
          <>
            <CompanyStatusBadge status={company.status} />
            {canWrite && !archived && (
              <>
                <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="size-4" /> Edit</Button>
                <Button variant="outline" onClick={() => setArchiveOpen(true)}>Archive</Button>
              </>
            )}
            {canWrite && archived && (
              <Button variant="outline" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id, action: "restore" })}>
                Restore
              </Button>
            )}
          </>
        }
      />

      {archived && (
        <div role="status" className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          This company is archived{company.archivedAt ? ` (since ${formatDate(company.archivedAt)})` : ""}. It cannot be edited or enrol participants until restored.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Company details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label="Registration no.">{company.registrationNo ?? dash}</Detail>
                <Detail label="Industry">{company.industry ?? dash}</Detail>
                <Detail label="Email">
                  {company.email ? <a className="inline-flex items-center gap-1.5 hover:underline" href={`mailto:${company.email}`}><Mail className="size-3.5" />{company.email}</a> : dash}
                </Detail>
                <Detail label="Phone">
                  {company.phone ? <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" />{company.phone}</span> : dash}
                </Detail>
                <div className="sm:col-span-2">
                  <Detail label="Address">
                    {company.address ? <span className="inline-flex items-start gap-1.5"><MapPin className="mt-0.5 size-3.5 shrink-0" />{company.address}</span> : dash}
                  </Detail>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Contacts</CardTitle>
              {canWrite && !archived && (
                <Button size="sm" onClick={() => { setEditingContact(null); setContactOpen(true); }}>
                  <Plus className="size-4" /> Add contact
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {company.contacts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No contacts yet. Add the people we deal with at this company.</p>
              ) : (
                <ul className="divide-y">
                  {company.contacts.map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0 text-sm">
                        <p className="flex items-center gap-2 font-medium">
                          {c.name}
                          {c.isPrimary && <Badge variant="secondary" className="gap-1"><Star className="size-3" /> Primary</Badge>}
                        </p>
                        {c.jobTitle && <p className="text-muted-foreground">{c.jobTitle}</p>}
                        <p className="text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
                      </div>
                      {canWrite && !archived && (
                        <div className="flex shrink-0 gap-1">
                          <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} onClick={() => { setEditingContact(c); setContactOpen(true); }}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Remove ${c.name}`} onClick={() => setRemoving(c)}>
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
          <CardContent><ActivityTimeline companyId={id} /></CardContent>
        </Card>
      </div>

      <CompanyFormDialog open={editOpen} onOpenChange={setEditOpen} company={company} />
      <ContactFormDialog open={contactOpen} onOpenChange={setContactOpen} companyId={id} contact={editingContact} />

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${company.name}?`}
        description="Archived companies cannot enrol new participants or be edited. All history is kept and you can restore the company later."
        confirmLabel="Archive"
        destructive
        pending={statusMutation.isPending}
        onConfirm={() => statusMutation.mutate({ id, action: "archive" })}
      />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? "contact"}?`}
        description="This removes the contact from the company. The change is recorded in the activity log."
        confirmLabel="Remove"
        destructive
        pending={removeContact.isPending}
        onConfirm={() => removing && removeContact.mutate(removing)}
      />
    </>
  );
}
