"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { Paged, SessionRow } from "@/lib/types";

function SessionList({ status, empty, action }: { status: "IN_PROGRESS" | "COMPLETED"; empty: string; action: string }) {
  const q = useQuery({
    queryKey: ["sessions", "attendance", status],
    queryFn: () => api<Paged<SessionRow>>("/sessions", { query: { status, pageSize: 10, order: status === "COMPLETED" ? "desc" : "asc" } }),
  });
  if (q.isLoading) return <Skeleton className="h-16 w-full" />;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{q.error.message}</p>;
  if (q.data!.items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {q.data!.items.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div>
            <Link href={`/sessions/${s.id}`} className="font-medium hover:underline">{s.course.name}</Link>
            <p className="text-xs text-muted-foreground">{s.reference} · {formatDateTime(s.startsAt)} · {s.seatsTaken} attendees</p>
          </div>
          <Button asChild size="sm" variant={status === "IN_PROGRESS" ? "default" : "outline"}><Link href={`/sessions/${s.id}`}>{action}</Link></Button>
        </li>
      ))}
    </ul>
  );
}

export function AttendancePage() {
  return (
    <>
      <PageHeader title="Attendance" description="Record who attended. Trainers see only the sessions they teach." />
      <Card>
        <CardHeader><CardTitle>Running now</CardTitle></CardHeader>
        <CardContent><SessionList status="IN_PROGRESS" empty="No session is in progress. Start a session from its page to take attendance." action="Take attendance" /></CardContent>
      </Card>
      <Card className="mt-4">
        <CardHeader><CardTitle>Recently completed</CardTitle></CardHeader>
        <CardContent><SessionList status="COMPLETED" empty="No completed sessions yet." action="Review" /></CardContent>
      </Card>
    </>
  );
}
