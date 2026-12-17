"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";

interface Tool { name: string; description: string; examples: string[] }
interface Answer { answer: string; tool: string | null; rows: Record<string, string | number | null>[]; examples: string[] }
interface Turn { question: string; reply: Answer }

export function Assistant() {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const tools = useQuery({ queryKey: ["assistant-tools"], queryFn: () => api<Tool[]>("/ai/assistant/tools"), staleTime: Infinity });
  const ask = useMutation({
    mutationFn: (q: string) => api<Answer>("/ai/assistant", { method: "POST", body: { question: q } }),
    onSuccess: (reply, q) => { setTurns((t) => [{ question: q, reply }, ...t]); setQuestion(""); },
    onError: (e) => toast.error(e.message),
  });
  const send = (q: string) => { if (q.trim().length >= 3 && !ask.isPending) ask.mutate(q.trim()); };
  const examples = (tools.data ?? []).flatMap((t) => t.examples);

  return (
    <>
      <PageHeader title="Assistant" description="Ask about your data in plain words. It only reads, only sees what your role allows, and never changes anything." />
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(question); }}>
        <Input aria-label="Your question" placeholder="For example: Which invoices are overdue?" maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} />
        <Button type="submit" disabled={ask.isPending || question.trim().length < 3}><Send className="size-4" /> {ask.isPending ? "Looking…" : "Ask"}</Button>
      </form>
      {examples.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2" aria-label="Example questions">
          {examples.map((x) => <Button key={x} type="button" size="sm" variant="outline" disabled={ask.isPending} onClick={() => send(x)}>{x}</Button>)}
        </div>
      )}
      <div className="space-y-3">
        {turns.map((t, i) => (
          <Card key={`${i}-${t.question}`}>
            <CardContent className="space-y-2 pt-6 text-sm">
              <p className="text-muted-foreground">{t.question}</p>
              <p className="font-medium">{t.reply.answer}</p>
              {t.reply.rows.length > 0 && <Rows rows={t.reply.rows} />}
              {t.reply.tool === null && t.reply.examples.length > 0 && (
                <p className="text-xs text-muted-foreground">Try: {t.reply.examples.slice(0, 3).join(" · ")}</p>
              )}
              {t.reply.tool && <p className="text-xs text-muted-foreground">Looked up: {t.reply.tool.replace(/_/g, " ")}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

function Rows({ rows }: { rows: Record<string, string | number | null>[] }) {
  const cols = Object.keys(rows[0]);
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-xs">
        <thead className="bg-muted/50"><tr>{cols.map((c) => <th key={c} className="px-2 py-1.5 font-medium capitalize">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t">{cols.map((c) => <td key={c} className="px-2 py-1.5">{r[c] ?? "-"}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
