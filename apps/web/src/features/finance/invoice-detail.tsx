"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Download, Pencil } from "lucide-react";
import { InvoiceEditDialog } from "./invoice-edit-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api-client";
import { isMoney, rmToSen } from "@/lib/form-errors";
import { formatDate, formatMoney } from "@/lib/format";
import type { InvoiceRow, PaymentMethod, PaymentRow } from "@/lib/types";
import { useCan } from "@/lib/user-context";

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "CHEQUE", label: "Cheque" }, { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Card" }, { value: "OTHER", label: "Other" },
];
const methodLabel = (m: PaymentMethod) => METHODS.find((x) => x.value === m)?.label ?? m;
const todayMy = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

type Dialogue = { kind: "edit" } | { kind: "pay" } | { kind: "void" } | { kind: "reverse"; payment: PaymentRow } | null;

export function InvoiceDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const canWrite = useCan("invoice:write");
  const canPay = useCan("payment:write");
  const [dialogue, setDialogue] = useState<Dialogue>(null);

  const { data: inv, isLoading, error, refetch } = useQuery({
    queryKey: ["invoice", id],
    queryFn: () => api<InvoiceRow>(`/invoices/${id}`),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["invoice", id] });
    void qc.invalidateQueries({ queryKey: ["invoices"] });
  };
  const issue = useMutation({
    mutationFn: () => api(`/invoices/${id}/issue`, { method: "POST" }),
    onSuccess: () => { toast.success("Invoice issued"); refresh(); },
    onError: (e) => { toast.error(e.message); refresh(); },
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-48 w-full" /></div>;
  if (error || !inv) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div role="alert" className="rounded-lg border p-10 text-center">
        <p className="font-medium">{notFound ? "Invoice not found" : "Could not load the invoice"}</p>
        <p className="text-sm text-muted-foreground">{error?.message}</p>
        {!notFound && <Button className="mt-4" variant="outline" onClick={() => void refetch()}>Try again</Button>}
      </div>
    );
  }

  const payable = inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID";
  return (
    <>
      <PageHeader
        title={inv.reference}
        description={`${inv.company.name}${inv.session ? ` · ${inv.session.reference}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={inv.status} />
            {inv.isOverdue && <Badge variant="destructive">Overdue</Badge>}
            {canWrite && inv.status === "DRAFT" && <Button variant="outline" onClick={() => setDialogue({ kind: "edit" })}><Pencil className="size-4" /> Edit</Button>}
            {inv.status !== "DRAFT" && (
              <Button asChild variant="outline"><a href={`/api/v1/invoices/${id}/pdf`} download><Download className="size-4" /> PDF</a></Button>
            )}
            {canWrite && inv.status === "DRAFT" && <Button disabled={issue.isPending} onClick={() => issue.mutate()}>{issue.isPending ? "Issuing…" : "Issue invoice"}</Button>}
            {canPay && payable && <Button onClick={() => setDialogue({ kind: "pay" })}>Record payment</Button>}
            {canWrite && inv.status !== "VOID" && inv.paidSen === 0 && <Button variant="outline" onClick={() => setDialogue({ kind: "void" })}>Void</Button>}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Lines</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="pb-2 font-normal">Description</th><th className="pb-2 text-right font-normal">Qty</th><th className="pb-2 text-right font-normal">Unit</th><th className="pb-2 text-right font-normal">Amount</th></tr></thead>
              <tbody className="divide-y">
                {inv.lines!.map((l) => (
                  <tr key={l.id}><td className="py-2">{l.description}</td><td className="py-2 text-right">{l.quantity}</td><td className="py-2 text-right">{formatMoney(l.unitPriceSen)}</td><td className="py-2 text-right">{formatMoney(l.amountSen)}</td></tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-4 ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{formatMoney(inv.subtotalSen)}</dd>
              <dt className="text-muted-foreground">Tax ({inv.taxRateBp / 100}%)</dt><dd className="text-right">{formatMoney(inv.taxSen)}</dd>
              <dt className="font-medium">Total</dt><dd className="text-right font-medium">{formatMoney(inv.totalSen)}</dd>
              <dt className="text-muted-foreground">Paid</dt><dd className="text-right">{formatMoney(inv.paidSen)}</dd>
              <dt className="font-medium">Balance due</dt><dd className="text-right font-medium">{formatMoney(inv.balanceSen)}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p><span className="text-muted-foreground">Due: </span>{inv.dueDate ? formatDate(inv.dueDate) : "-"}</p>
            <p><span className="text-muted-foreground">Issued: </span>{inv.issuedAt ? formatDate(inv.issuedAt) : "Not issued yet"}</p>
            {inv.notes && <p><span className="text-muted-foreground">Notes: </span>{inv.notes}</p>}
            {inv.voidReason && <p><span className="text-muted-foreground">Voided because: </span>{inv.voidReason}</p>}
          </CardContent>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
        <CardContent>
          {inv.payments!.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments recorded.</p>
          ) : (
            <ul className="divide-y">
              {inv.payments!.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div>
                    <p className={p.status === "REVERSED" ? "text-muted-foreground line-through" : "font-medium"}>{formatMoney(p.amountSen)} · {methodLabel(p.method)}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.reference} · paid {formatDate(p.paidOn)} · recorded by {p.recordedBy.fullName}
                      {p.note && ` · ${p.note}`}{p.reverseReason && ` · reversed: ${p.reverseReason}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={p.status} />
                    {canPay && p.status === "RECORDED" && <Button variant="ghost" size="sm" onClick={() => setDialogue({ kind: "reverse", payment: p })}>Reverse</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <InvoiceEditDialog invoice={inv} open={dialogue?.kind === "edit"} onOpenChange={(o) => !o && setDialogue(null)} />
      <Dialog open={!!dialogue && dialogue.kind !== "edit"} onOpenChange={(o) => !o && setDialogue(null)}>
        <DialogContent>
          {dialogue?.kind === "pay" && <PayBody invoice={inv} onClose={() => setDialogue(null)} onDone={refresh} />}
          {dialogue?.kind === "void" && <ReasonBody title={`Void ${inv.reference}?`} hint="A void invoice cannot be issued or paid. The record is kept." action="Void invoice" url={`/invoices/${id}/void`} onClose={() => setDialogue(null)} onDone={refresh} />}
          {dialogue?.kind === "reverse" && <ReasonBody title={`Reverse ${dialogue.payment.reference}?`} hint={`The ${formatMoney(dialogue.payment.amountSen)} payment stays on record, marked reversed, and the balance is restored.`} action="Reverse payment" url={`/payments/${dialogue.payment.id}/reverse`} onClose={() => setDialogue(null)} onDone={refresh} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PayBody({ invoice, onClose, onDone }: { invoice: InvoiceRow; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState((invoice.balanceSen / 100).toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [paidOn, setPaidOn] = useState(todayMy());
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const sen = isMoney(amount) ? rmToSen(amount) : 0;
  const amountError = sen < 1 ? "Enter an amount like 250.00" : sen > invoice.balanceSen ? `More than the balance due (${formatMoney(invoice.balanceSen)})` : undefined;
  const dateError = !paidOn ? "Choose a date" : paidOn > todayMy() ? "Cannot be in the future" : undefined;

  const run = useMutation({
    mutationFn: () => api(`/invoices/${invoice.id}/payments`, { method: "POST", body: { amountSen: sen, method, paidOn, note } }),
    onSuccess: () => { toast.success("Payment recorded"); onDone(); onClose(); },
    onError: (e) => { toast.error(e.message); onDone(); },
  });
  return (
    <>
      <DialogHeader>
        <DialogTitle>Record payment</DialogTitle>
        <DialogDescription>Balance due {formatMoney(invoice.balanceSen)}. A recorded payment cannot be edited, only reversed.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <Field id="pay-amount" label="Amount (RM)" required error={touched ? amountError : undefined}>
          <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pay-method" label="Method">
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger id="pay-method" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="pay-date" label="Paid on" required error={touched ? dateError : undefined}>
            <Input id="pay-date" type="date" max={todayMy()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
        </div>
        <Field id="pay-note" label="Note"><Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>Back</Button>
        <Button disabled={run.isPending} onClick={() => (amountError || dateError ? setTouched(true) : run.mutate())}>{run.isPending ? "Saving…" : "Record payment"}</Button>
      </DialogFooter>
    </>
  );
}

function ReasonBody({
  title, hint, action, url, onClose, onDone,
}: { title: string; hint: string; action: string; url: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const tooShort = reason.trim().length < 3;
  const run = useMutation({
    mutationFn: () => api(url, { method: "POST", body: { reason } }),
    onSuccess: () => { toast.success("Done"); onDone(); onClose(); },
    onError: (e) => { toast.error(e.message); onDone(); },
  });
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{hint}</DialogDescription></DialogHeader>
      <Field id="reason" label="Reason" required error={touched && tooShort ? "Give a reason (at least 3 characters)" : undefined}>
        <Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={run.isPending}>Back</Button>
        <Button variant="destructive" disabled={run.isPending} onClick={() => (tooShort ? setTouched(true) : run.mutate())}>{run.isPending ? "Saving…" : action}</Button>
      </DialogFooter>
    </>
  );
}
