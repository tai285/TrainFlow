"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatDateTime, formatMoney } from "@/lib/format";
import { useCurrentUser } from "@/lib/user-context";

interface DashboardData {
  upcomingSessions?: { total: number; items: { id: string; reference: string; startsAt: string; status: string; courseName: string }[] };
  pendingApprovals?: { total: number; items: { id: string; reference: string; topic: string; companyName: string }[] };
  outstandingPayments?: { outstandingSen: number; openInvoices: number; overdueSen: number; overdueInvoices: number };
  attendanceToRecord?: { total: number; items: { id: string; reference: string; courseName: string }[] };
}

function Widget({ title, big, children }: { title: string; big: ReactNode; children?: ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle></CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold tracking-tight">{big}</p>
        {children}
      </CardContent>
    </Card>
  );
}

const List = ({ children }: { children: ReactNode }) => <ul className="mt-3 space-y-1.5 text-sm">{children}</ul>;

export function DashboardView() {
  const user = useCurrentUser();
  const { data, isLoading, error } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardData>("/dashboard") });

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.fullName}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Signed in as {user.role.toLowerCase().replace("_", " ")}.</p>

      {isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>
      ) : error || !data ? (
        <p role="alert" className="mt-6 text-sm text-destructive">{error?.message ?? "Could not load the dashboard"}</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {data.upcomingSessions && (
            <Widget title="Upcoming sessions" big={data.upcomingSessions.total}>
              {data.upcomingSessions.items.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Nothing scheduled.</p>
              ) : (
                <List>
                  {data.upcomingSessions.items.map((s) => (
                    <li key={s.id}>
                      <Link href={`/sessions/${s.id}`} className="font-medium hover:underline">{s.courseName}</Link>
                      <span className="block text-xs text-muted-foreground">{s.reference} · {formatDateTime(s.startsAt)}</span>
                    </li>
                  ))}
                </List>
              )}
            </Widget>
          )}
          {data.pendingApprovals && (
            <Widget title="Waiting for your approval" big={data.pendingApprovals.total}>
              {data.pendingApprovals.items.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Nothing is waiting for you.</p>
              ) : (
                <List>
                  {data.pendingApprovals.items.map((r) => (
                    <li key={r.id}>
                      <Link href={`/requests/${r.id}`} className="font-medium hover:underline">{r.topic}</Link>
                      <span className="block text-xs text-muted-foreground">{r.reference} · {r.companyName}</span>
                    </li>
                  ))}
                </List>
              )}
              <Link href="/approvals" className="mt-3 inline-block text-sm text-muted-foreground hover:underline">Open approvals</Link>
            </Widget>
          )}
          {data.outstandingPayments && (
            <Widget title="Outstanding payments" big={formatMoney(data.outstandingPayments.outstandingSen)}>
              <p className="mt-3 text-sm text-muted-foreground">{data.outstandingPayments.openInvoices} open {data.outstandingPayments.openInvoices === 1 ? "invoice" : "invoices"}</p>
              <p className={`text-sm ${data.outstandingPayments.overdueInvoices > 0 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                {data.outstandingPayments.overdueInvoices} overdue ({formatMoney(data.outstandingPayments.overdueSen)})
              </p>
              <Link href="/finance" className="mt-3 inline-block text-sm text-muted-foreground hover:underline">Open finance</Link>
            </Widget>
          )}
          {data.attendanceToRecord && (
            <Widget title="Attendance to record" big={data.attendanceToRecord.total}>
              {data.attendanceToRecord.items.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">All running sessions are up to date.</p>
              ) : (
                <List>
                  {data.attendanceToRecord.items.map((s) => (
                    <li key={s.id}>
                      <Link href={`/sessions/${s.id}`} className="font-medium hover:underline">{s.courseName}</Link>
                      <span className="block text-xs text-muted-foreground">{s.reference}</span>
                    </li>
                  ))}
                </List>
              )}
            </Widget>
          )}
        </div>
      )}
    </div>
  );
}
