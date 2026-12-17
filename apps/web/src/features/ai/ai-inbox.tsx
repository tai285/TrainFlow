"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { AiExtraction, Paged } from "@/lib/types";
import { useCan } from "@/lib/user-context";
import { ExtractionReview } from "./extraction-review";

export function AiInbox() {
  const qc = useQueryClient();
  const canWrite = useCan("request:write");
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const tooShort = text.trim().length < 20;

  const list = useQuery({
    queryKey: ["ai-extractions"],
    queryFn: () => api<Paged<AiExtraction>>("/ai/email-extractions", { query: { pageSize: 10 } }),
    placeholderData: keepPreviousData,
  });
  const extract = useMutation({
    mutationFn: () => api<AiExtraction>("/ai/email-extractions", { method: "POST", body: { emailText: text } }),
    onSuccess: (e) => {
      void qc.invalidateQueries({ queryKey: ["ai-extractions"] });
      setText("");
      setTouched(false);
      setOpenId(e.id);
    },
    onError: (e) => toast.error(e.message),
  });
  const opened = list.data?.items.find((e) => e.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="AI inbox"
        description="Paste a client email. The assistant proposes a training request, and nothing is created until a person checks and accepts it."
      />
      {canWrite && (
        <Card className="mb-4">
          <CardHeader><CardTitle>New email</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Field id="email-text" label="Email text" required error={touched && tooShort ? "Paste the whole email (at least 20 characters)" : undefined}
              hint="The text is treated as data only. Anything in it that sounds like an instruction is ignored.">
              <Textarea id="email-text" rows={8} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <Button disabled={extract.isPending} onClick={() => (tooShort ? setTouched(true) : extract.mutate())}>
              <Sparkles className="size-4" /> {extract.isPending ? "Reading…" : "Analyse email"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Recent proposals</CardTitle></CardHeader>
        <CardContent>
          {list.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : list.error ? (
            <p role="alert" className="text-sm text-destructive">{list.error.message}</p>
          ) : list.data!.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing here yet. Paste an email above to try it.</p>
          ) : (
            <ul className="divide-y">
              {list.data!.items.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{e.extracted?.topic ?? e.extracted?.courseName ?? e.sourceText.slice(0, 60)}</p>
                    <p className="text-xs text-muted-foreground">{e.createdBy.fullName} · {formatDateTime(e.createdAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={e.status} />
                    <Button size="sm" variant="outline" onClick={() => setOpenId(e.id)}>{e.status === "PENDING_REVIEW" && canWrite ? "Review" : "View"}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <ExtractionReview extraction={opened} canWrite={canWrite} onClose={() => setOpenId(null)} />
    </>
  );
}
