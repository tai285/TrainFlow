"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { parseOperations, type Operation } from "./parse";

const METHOD_TONE: Record<string, string> = {
  GET: "bg-sky-600/10 text-sky-700 dark:text-sky-400",
  POST: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  PUT: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  PATCH: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  DELETE: "bg-red-600/10 text-red-700 dark:text-red-400",
};

export function ApiDocs() {
  const [filter, setFilter] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: ["openapi"],
    queryFn: async () => parseOperations(await api("/openapi.json")),
    staleTime: Infinity,
  });
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data ?? []).filter((o) => !q || `${o.method} ${o.path} ${o.tag} ${o.permissions.join(" ")}`.toLowerCase().includes(q));
  }, [data, filter]);
  const groups = useMemo(() => {
    const m = new Map<string, Operation[]>();
    for (const o of shown) m.set(o.tag, [...(m.get(o.tag) ?? []), o]);
    return [...m.entries()];
  }, [shown]);

  return (
    <>
      <PageHeader
        title="API reference"
        description="Generated from the running code: every route, who may call it, and what it accepts. The raw document is at /api/v1/openapi.json."
      />
      <div className="relative mb-4 max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input aria-label="Filter routes" placeholder="Filter by path, method, tag or permission" className="pl-8" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">{error.message}</p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No routes match.</p>
      ) : (
        <div className="space-y-6">
          {groups.map(([tag, ops]) => (
            <section key={tag} aria-labelledby={`tag-${tag}`}>
              <h2 id={`tag-${tag}`} className="mb-2 text-sm font-semibold">{tag} <span className="font-normal text-muted-foreground">({ops.length})</span></h2>
              <ul className="divide-y rounded-lg border">
                {ops.map((o) => (
                  <li key={o.key}>
                    <details className="group p-3 text-sm">
                      <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                        <Badge className={`w-16 justify-center font-mono ${METHOD_TONE[o.method] ?? ""}`}>{o.method}</Badge>
                        <code className="break-all">{o.path}</code>
                        {o.isPublic ? <Badge variant="outline">public</Badge> : o.permissions.length === 0 ? <Badge variant="secondary">any signed-in user</Badge> : o.permissions.map((p) => <Badge key={p} variant="secondary">{p}</Badge>)}
                      </summary>
                      <div className="mt-3 space-y-3 pl-1 text-xs">
                        <p className="text-muted-foreground">{o.description}</p>
                        <FieldList title="Parameters" fields={o.params} />
                        <FieldList title="Body" fields={o.body} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function FieldList({ title, fields }: { title: string; fields: { name: string; type: string; required: boolean }[] }) {
  if (fields.length === 0) return null;
  return (
    <div>
      <p className="mb-1 font-medium">{title}</p>
      <ul className="space-y-0.5">
        {fields.map((f) => (
          <li key={f.name} className="flex flex-wrap gap-2">
            <code>{f.name}{f.required && <span className="text-destructive" aria-label="required"> *</span>}</code>
            <span className="text-muted-foreground">{f.type}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
