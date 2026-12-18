"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { isMoney, rmToSen } from "@/lib/form-errors";
import { formatDate } from "@/lib/format";
import type { Company, InvoiceRow, Paged, SessionRow } from "@/lib/types";

type Line = { description: string; quantity: string; price: string };
const blankLine = (): Line => ({ description: "", quantity: "1", price: "" });

export function InvoiceFormDialog({
  open, onOpenChange, onSaved,
}: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: (id: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {open && <Body onClose={() => onOpenChange(false)} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"session" | "custom">("session");
  const [companyId, setCompanyId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [taxPct, setTaxPct] = useState("0");
  const [dueInDays, setDueInDays] = useState("30");
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const companies = useQuery({
    queryKey: ["companies", "options"],
    queryFn: () => api<Paged<Company>>("/companies", { query: { status: "ACTIVE", pageSize: 100 } }),
  });
  const sessions = useQuery({
    queryKey: ["sessions", "billable"],
    queryFn: () => api<Paged<SessionRow>>("/sessions", { query: { pageSize: 100, order: "desc" } }),
    enabled: mode === "session",
  });

  const taxOk = /^\d{1,2}(\.\d{1,2})?$|^100$/.test(taxPct) && Number(taxPct) <= 100;
  const daysOk = /^\d{1,3}$/.test(dueInDays) && Number(dueInDays) <= 365;
  const linesOk = lines.every((l) => l.description.trim().length >= 2 && /^\d+$/.test(l.quantity) && Number(l.quantity) >= 1 && isMoney(l.price));
  const valid = !!companyId && taxOk && daysOk && (mode === "session" ? !!sessionId : linesOk);

  const save = useMutation({
    mutationFn: () =>
      api<InvoiceRow>("/invoices", {
        method: "POST",
        body: {
          companyId,
          taxRateBp: Math.round(Number(taxPct) * 100),
          dueInDays: Number(dueInDays),
          notes,
          ...(mode === "session"
            ? { sessionId }
            : { lines: lines.map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unitPriceSen: rmToSen(l.price) })) }),
        },
      }),
    onSuccess: (inv) => {
      toast.success(`Created draft ${inv.reference}`);
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      onClose();
      onSaved(inv.id);
    },
    onError: (e) => toast.error(e.message),
  });

  const setLine = (i: number, patch: Partial<Line>) => setLines((p) => p.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <>
      <DialogHeader>
        <DialogTitle>New invoice</DialogTitle>
        <DialogDescription>Saved as a draft. Review it, then issue it from the invoice page.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <Field id="inv-company" label="Company" required error={submitted && !companyId ? "Choose a company" : undefined}>
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger id="inv-company" className="w-full"><SelectValue placeholder="Select a company" /></SelectTrigger>
            <SelectContent>{(companies.data?.items ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <div role="group" aria-label="Invoice lines source" className="flex gap-2">
          <Button type="button" size="sm" variant={mode === "session" ? "default" : "outline"} aria-pressed={mode === "session"} onClick={() => setMode("session")}>Bill a session</Button>
          <Button type="button" size="sm" variant={mode === "custom" ? "default" : "outline"} aria-pressed={mode === "custom"} onClick={() => setMode("custom")}>Custom lines</Button>
        </div>
        {mode === "session" ? (
          <Field id="inv-session" label="Session" required hint="Bills this company's confirmed participants at the course fee" error={submitted && !sessionId ? "Choose a session" : undefined}>
            <Select value={sessionId} onValueChange={setSessionId}>
              <SelectTrigger id="inv-session" className="w-full"><SelectValue placeholder="Select a session" /></SelectTrigger>
              <SelectContent>
                {(sessions.data?.items ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.reference} · {s.course.name} · {formatDate(s.startsAt)}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_7rem_auto] items-start gap-2">
                <Input aria-label={`Line ${i + 1} description`} placeholder="Description" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                <Input aria-label={`Line ${i + 1} quantity`} inputMode="numeric" placeholder="Qty" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                <Input aria-label={`Line ${i + 1} unit price in RM`} inputMode="decimal" placeholder="RM each" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            {submitted && !linesOk && <p role="alert" className="text-xs text-destructive">Each line needs a description, a whole quantity and a price like 1250.50</p>}
            <Button type="button" variant="outline" size="sm" disabled={lines.length >= 50} onClick={() => setLines((p) => [...p, blankLine()])}><Plus className="size-4" /> Add line</Button>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="inv-tax" label="Tax rate (%)" hint="SST is added on top of the line total" error={submitted && !taxOk ? "0 to 100, up to 2 decimals" : undefined}>
            <Input id="inv-tax" inputMode="decimal" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
          </Field>
          <Field id="inv-due" label="Due in (days)" error={submitted && !daysOk ? "0 to 365" : undefined}>
            <Input id="inv-due" inputMode="numeric" value={dueInDays} onChange={(e) => setDueInDays(e.target.value)} />
          </Field>
        </div>
        <Field id="inv-notes" label="Notes"><Textarea id="inv-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button disabled={save.isPending} onClick={() => (valid ? save.mutate() : setSubmitted(true))}>{save.isPending ? "Saving…" : "Save draft"}</Button>
      </DialogFooter>
    </>
  );
}
