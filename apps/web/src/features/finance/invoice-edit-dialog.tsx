"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { isMoney, rmToSen, senToRm } from "@/lib/form-errors";
import type { InvoiceRow } from "@/lib/types";

type Line = { description: string; quantity: string; price: string };

// A draft can be changed freely; once issued the amounts are fixed (the API refuses edits), so this only opens for drafts.
export function InvoiceEditDialog({ invoice, open, onOpenChange }: { invoice: InvoiceRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <Body invoice={invoice} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function Body({ invoice, onClose }: { invoice: InvoiceRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [lines, setLines] = useState<Line[]>(
    (invoice.lines ?? []).map((l) => ({ description: l.description, quantity: String(l.quantity), price: senToRm(l.unitPriceSen) })),
  );
  const [taxPct, setTaxPct] = useState(String(invoice.taxRateBp / 100));
  const [dueDate, setDueDate] = useState(invoice.dueDate?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(invoice.notes ?? "");
  const [submitted, setSubmitted] = useState(false);

  const taxOk = /^\d{1,3}(\.\d{1,2})?$/.test(taxPct) && Number(taxPct) <= 100;
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
  const linesOk = lines.length > 0 && lines.every((l) => l.description.trim().length >= 2 && /^\d+$/.test(l.quantity) && Number(l.quantity) >= 1 && isMoney(l.price));
  const valid = taxOk && dateOk && linesOk;

  const save = useMutation({
    mutationFn: () =>
      api<InvoiceRow>(`/invoices/${invoice.id}`, {
        method: "PATCH",
        body: {
          lines: lines.map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unitPriceSen: rmToSen(l.price) })),
          taxRateBp: Math.round(Number(taxPct) * 100),
          dueDate,
          notes,
        },
      }),
    onSuccess: () => {
      toast.success("Draft updated");
      void qc.invalidateQueries({ queryKey: ["invoice", invoice.id] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      onClose();
    },
    onError: (e) => { toast.error(e.message); void qc.invalidateQueries({ queryKey: ["invoice", invoice.id] }); },
  });
  const setLine = (i: number, patch: Partial<Line>) => setLines((p) => p.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit draft {invoice.reference}</DialogTitle>
        <DialogDescription>Totals are recalculated when you save. Once the invoice is issued these amounts are fixed.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_5rem_7rem_auto] items-start gap-2">
              <Input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
              <Input aria-label={`Line ${i + 1} quantity`} inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
              <Input aria-label={`Line ${i + 1} unit price in RM`} inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          {submitted && !linesOk && <p role="alert" className="text-xs text-destructive">Each line needs a description, a whole quantity and a price like 1250.50</p>}
          <Button type="button" variant="outline" size="sm" disabled={lines.length >= 50} onClick={() => setLines((p) => [...p, { description: "", quantity: "1", price: "" }])}>
            <Plus className="size-4" /> Add line
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ie-tax" label="Tax rate (%)" error={submitted && !taxOk ? "0 to 100, up to 2 decimals" : undefined}>
            <Input id="ie-tax" inputMode="decimal" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
          </Field>
          <Field id="ie-due" label="Due date" error={submitted && !dateOk ? "Choose a due date" : undefined}>
            <Input id="ie-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <Field id="ie-notes" label="Notes"><Textarea id="ie-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button disabled={save.isPending} onClick={() => (valid ? save.mutate() : setSubmitted(true))}>{save.isPending ? "Saving…" : "Save changes"}</Button>
      </DialogFooter>
    </>
  );
}
