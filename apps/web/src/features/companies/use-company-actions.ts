"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import type { Company } from "@/lib/types";

// Archive / restore, shared by the list and the detail page.
export function useCompanyStatusMutation(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "archive" | "restore" }) =>
      api<Company>(`/companies/${id}/${action}`, { method: "POST" }),
    onSuccess: (company, { action }) => {
      toast.success(action === "archive" ? `Archived ${company.name}` : `Restored ${company.name}`);
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["company", company.id] });
      void qc.invalidateQueries({ queryKey: ["company-history", company.id] });
      onDone?.();
    },
    onError: (e) => toast.error(e.message),
  });
}
