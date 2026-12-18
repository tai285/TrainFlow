"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import type { CertificateVerification } from "@/lib/types";

// Public page: no login, no sidebar. Shows only what a third party needs to trust the certificate.
export function VerifyCertificate({ code }: { code: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["verify", code],
    queryFn: () => api<CertificateVerification>(`/verify/${encodeURIComponent(code)}`),
    retry: false,
  });
  const notFound = error instanceof ApiError && (error.status === 404 || error.status === 400);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Certificate verification</h1>
      {isLoading ? (
        <p className="text-muted-foreground">Checking…</p>
      ) : notFound ? (
        <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 p-4">
          <XCircle className="size-6 shrink-0 text-destructive" />
          <div><p className="font-medium">No certificate found</p><p className="text-sm text-muted-foreground">Check the code and try again. A code that does not match is not a genuine certificate.</p></div>
        </div>
      ) : error ? (
        <p role="alert" className="text-destructive">Could not check right now. Please try again later.</p>
      ) : (
        <div className="space-y-4">
          <div className={`flex gap-3 rounded-lg border p-4 ${data!.valid ? "border-green-600/40" : "border-destructive/40"}`} role="status">
            {data!.valid ? <CheckCircle2 className="size-6 shrink-0 text-green-600" /> : <XCircle className="size-6 shrink-0 text-destructive" />}
            <div>
              <p className="font-medium">{data!.valid ? "This certificate is valid" : "This certificate has been revoked"}</p>
              {!data!.valid && data!.revokedAt && <p className="text-sm text-muted-foreground">Revoked on {formatDate(data!.revokedAt)}</p>}
            </div>
          </div>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">Awarded to</dt><dd className="font-medium">{data!.participantName}</dd>
            <dt className="text-muted-foreground">Course</dt><dd>{data!.courseName}</dd>
            <dt className="text-muted-foreground">Training date</dt>
            <dd>{formatDate(data!.sessionStart)}{formatDate(data!.sessionEnd) !== formatDate(data!.sessionStart) && ` to ${formatDate(data!.sessionEnd)}`}</dd>
            <dt className="text-muted-foreground">Certificate no.</dt><dd className="font-mono">{data!.reference}</dd>
            <dt className="text-muted-foreground">Issued</dt><dd>{formatDate(data!.issuedAt)}</dd>
          </dl>
        </div>
      )}
      <p className="text-xs text-muted-foreground">TrainFlow demo project. Fictional training provider; not an official HRD Corp service.</p>
    </main>
  );
}
