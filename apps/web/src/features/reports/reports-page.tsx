"use client";

import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Field } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { formatMoney } from "@/lib/format";
import { useCan } from "@/lib/user-context";

type Counts = Record<string, number>;
interface OperationsReport {
  sessionsByStatus: Counts; enrolmentsByStatus: Counts; attendanceByStatus: Counts; requestsByStatus: Counts;
  attendanceRate: number | null; certificatesIssued: number;
}
interface FinanceReport {
  invoicedSen: number; invoiceCount: number; receivedSen: number; paymentCount: number;
  outstandingSen: number; openInvoices: number; overdueSen: number; overdueInvoices: number;
  topOutstandingCompanies: { companyId: string; name: string; reference: string; outstandingSen: number }[];
}

const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

function Breakdown({ title, counts }: { title: string; counts: Counts }) {
  const rows = Object.entries(counts);
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data.</p>
      ) : (
        <ul className="space-y-0.5 text-sm">
          {rows.map(([k, v]) => <li key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{label(k)}</span><span>{v}</span></li>)}
        </ul>
      )}
    </div>
  );
}

const Stat = ({ name, value }: { name: string; value: ReactNode }) => (
  <div><p className="text-xs text-muted-foreground">{name}</p><p className="text-xl font-semibold">{value}</p></div>
);

export function ReportsPage() {
  const canOps = useCan("report:operations");
  const canFin = useCan("report:finance");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalid = !!from && !!to && from > to;
  const range = invalid ? {} : { from: from || undefined, to: to || undefined };
  const qs = new URLSearchParams(Object.entries(range).filter(([, v]) => v) as [string, string][]).toString();

  const ops = useQuery({
    queryKey: ["report-ops", range], enabled: canOps && !invalid,
    queryFn: () => api<OperationsReport>("/reports/operations", { query: range }),
  });
  const fin = useQuery({
    queryKey: ["report-fin", range], enabled: canFin && !invalid,
    queryFn: () => api<FinanceReport>("/reports/finance", { query: range }),
  });
  const csv = (name: string) => `/api/v1/reports/${name}.csv${qs ? `?${qs}` : ""}`;

  return (
    <>
      <PageHeader title="Reports" description="Summaries for the chosen period. Leave the dates empty for everything." />
      <div className="mb-4 flex flex-wrap gap-4">
        <Field id="rep-from" label="From"><Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field id="rep-to" label="To" error={invalid ? "End date is before the start date" : undefined}>
          <Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>

      {canOps && (
        <Card className="mb-4">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Operations</CardTitle>
            <Button asChild variant="outline" size="sm" aria-disabled={invalid}><a href={csv("sessions")} download><Download className="size-4" /> Sessions CSV</a></Button>
          </CardHeader>
          <CardContent>
            {ops.isLoading ? <Skeleton className="h-24" /> : ops.error ? <p role="alert" className="text-sm text-destructive">{ops.error.message}</p> : ops.data && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-8">
                  <Stat name="Attendance rate" value={ops.data.attendanceRate === null ? "-" : `${ops.data.attendanceRate}%`} />
                  <Stat name="Certificates issued" value={ops.data.certificatesIssued} />
                </div>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                  <Breakdown title="Sessions" counts={ops.data.sessionsByStatus} />
                  <Breakdown title="Enrolments" counts={ops.data.enrolmentsByStatus} />
                  <Breakdown title="Attendance" counts={ops.data.attendanceByStatus} />
                  <Breakdown title="Requests" counts={ops.data.requestsByStatus} />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {canFin && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Finance</CardTitle>
            <Button asChild variant="outline" size="sm" aria-disabled={invalid}><a href={csv("invoices")} download><Download className="size-4" /> Invoices CSV</a></Button>
          </CardHeader>
          <CardContent>
            {fin.isLoading ? <Skeleton className="h-24" /> : fin.error ? <p role="alert" className="text-sm text-destructive">{fin.error.message}</p> : fin.data && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-8">
                  <Stat name={`Invoiced (${fin.data.invoiceCount})`} value={formatMoney(fin.data.invoicedSen)} />
                  <Stat name={`Received (${fin.data.paymentCount})`} value={formatMoney(fin.data.receivedSen)} />
                  <Stat name={`Outstanding (${fin.data.openInvoices})`} value={formatMoney(fin.data.outstandingSen)} />
                  <Stat name={`Overdue (${fin.data.overdueInvoices})`} value={formatMoney(fin.data.overdueSen)} />
                </div>
                <div>
                  <h3 className="mb-1 text-sm font-medium">Largest balances</h3>
                  {fin.data.topOutstandingCompanies.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No open balances.</p>
                  ) : (
                    <ul className="space-y-0.5 text-sm">
                      {fin.data.topOutstandingCompanies.map((c) => (
                        <li key={c.companyId} className="flex justify-between gap-4"><span>{c.name} <span className="text-muted-foreground">{c.reference}</span></span><span>{formatMoney(c.outstandingSen)}</span></li>
                      ))}
                    </ul>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Invoiced, outstanding and overdue cover invoices issued in the period; received covers payments dated in the period.</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
