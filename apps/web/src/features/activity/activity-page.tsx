"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

interface ActivityItem {
  id: string;
  at: string;
  actorName: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
}
interface ActivityPage {
  items: ActivityItem[];
  nextCursor: string | null;
}

// Kinds of record that appear in the feed. The list is only a convenience filter; the API accepts any name.
const ENTITIES = ["Company", "Participant", "Course", "Trainer", "TrainingSession", "Enrolment", "TrainingRequest", "Invoice", "Payment", "Certificate", "User"];
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

export function ActivityPage() {
  const [entity, setEntity] = useState("");
  const feed = useInfiniteQuery({
    queryKey: ["activity", entity],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api<ActivityPage>("/activity", { query: { limit: 20, entity: entity || undefined, before: pageParam } }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 15_000, // the feed is filled a moment after each change, so a light refresh keeps it current
  });
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title="Activity" description="Who changed what, newest first. A read-only view of the audit log." />
      <div className="mb-4">
        <label htmlFor="activity-entity" className="mb-1 block text-sm font-medium">Kind of record</label>
        <select
          id="activity-entity"
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
        >
          <option value="">All records</option>
          {ENTITIES.map((e) => <option key={e} value={e}>{words(e)}</option>)}
        </select>
      </div>

      <Card>
        <CardContent className="p-0">
          {feed.isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6" /></div>
          ) : feed.error ? (
            <p role="alert" className="p-4 text-sm text-destructive">{feed.error.message}</p>
          ) : items.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <ul className="divide-y">
              {items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                  <span>{i.summary}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(i.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {feed.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={() => void feed.fetchNextPage()} disabled={feed.isFetchingNextPage}>
            {feed.isFetchingNextPage ? "Loading..." : "Load more"}
          </Button>
        </div>
      )}
    </>
  );
}
