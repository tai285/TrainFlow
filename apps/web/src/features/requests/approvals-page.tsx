"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDate, formatMoney } from "@/lib/format";
import type { ApprovalConfigStep, Paged, TrainingRequestRow } from "@/lib/types";
import { useCan } from "@/lib/user-context";

const ROLES = [
  { value: "OPERATIONS", label: "Operations Staff" },
  { value: "MANAGER", label: "Manager" },
  { value: "ADMIN", label: "Administrator" },
];

type StepDraft = { name: string; roleName: string };

export function ApprovalsPage() {
  const canConfigure = useCan("approval:configure");
  const inbox = useQuery({
    queryKey: ["pending-approvals"],
    queryFn: () => api<Paged<TrainingRequestRow>>("/training-requests/pending-approval"),
  });

  return (
    <>
      <PageHeader title="Approvals" description="Requests waiting for your decision, and the approval chain they follow." />
      <Card>
        <CardHeader><CardTitle>Waiting for you</CardTitle></CardHeader>
        <CardContent>
          {inbox.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : inbox.error ? (
            <p role="alert" className="text-sm text-destructive">{inbox.error.message}</p>
          ) : inbox.data!.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is waiting for you. Requests you created, or already decided, do not appear here.</p>
          ) : (
            <ul className="divide-y">
              {inbox.data!.items.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <Link href={`/requests/${r.id}`} className="font-medium hover:underline">{r.topic}</Link>
                    <p className="text-xs text-muted-foreground">
                      {r.reference} · {r.company.name} · {r.participantCount} people
                      {r.estimatedFeeSen !== null && ` · ${formatMoney(r.estimatedFeeSen)}`}
                      {r.submittedAt && ` · submitted ${formatDate(r.submittedAt)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{r.currentStep?.name}</span>
                    <Button asChild size="sm"><Link href={`/requests/${r.id}`}>Review</Link></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <ChainCard canConfigure={canConfigure} />
    </>
  );
}

function ChainCard({ canConfigure }: { canConfigure: boolean }) {
  const config = useQuery({ queryKey: ["approval-config"], queryFn: () => api<ApprovalConfigStep[]>("/approval-config") });
  return (
    <Card className="mt-4">
      <CardHeader><CardTitle>Approval chain</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Steps run in order. The person who created a request, or who already decided an earlier step of it, cannot decide another step.
          Requests already submitted keep the chain they started with.
        </p>
        {config.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : config.error ? (
          <p role="alert" className="text-sm text-destructive">{config.error.message}</p>
        ) : canConfigure ? (
          // Keyed by the saved data so the editable copy resets whenever the server data changes.
          <ChainEditor key={JSON.stringify(config.data)} initial={config.data!.map((s) => ({ name: s.name, roleName: s.roleName }))} />
        ) : (
          <ol className="space-y-1 text-sm">
            {config.data!.map((s) => (
              <li key={s.stepOrder}>{s.stepOrder}. {s.name} <span className="text-muted-foreground">({ROLES.find((r) => r.value === s.roleName)?.label ?? s.roleName})</span></li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function ChainEditor({ initial }: { initial: StepDraft[] }) {
  const qc = useQueryClient();
  const [steps, setSteps] = useState<StepDraft[]>(initial);

  const save = useMutation({
    mutationFn: () => api<ApprovalConfigStep[]>("/approval-config", { method: "PUT", body: { steps } }),
    onSuccess: () => {
      toast.success("Approval chain saved. It applies to requests submitted from now on.");
      void qc.invalidateQueries({ queryKey: ["approval-config"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const update = (i: number, patch: Partial<StepDraft>) => setSteps((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const invalid = steps.length === 0 || steps.some((s) => s.name.trim().length < 2);

  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-sm text-muted-foreground">{i + 1}.</span>
            <Input aria-label={`Step ${i + 1} name`} className="min-w-40 flex-1" value={s.name} onChange={(e) => update(i, { name: e.target.value })} />
            <Select value={s.roleName} onValueChange={(v) => update(i, { roleName: v })}>
              <SelectTrigger className="w-44" aria-label={`Step ${i + 1} role`}><SelectValue /></SelectTrigger>
              <SelectContent>{ROLES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} disabled={steps.length === 1}
              onClick={() => setSteps((p) => p.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button variant="outline" disabled={steps.length >= 5} onClick={() => setSteps((p) => [...p, { name: "", roleName: "MANAGER" }])}>
          <Plus className="size-4" /> Add step
        </Button>
        <Button disabled={invalid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save chain"}</Button>
      </div>
    </div>
  );
}
