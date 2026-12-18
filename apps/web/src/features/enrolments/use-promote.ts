import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api-client";

export function usePromoteEnrolment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/enrolments/${id}/promote`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Participant promoted from the waitlist");
      void qc.invalidateQueries({ queryKey: ["enrolments"] });
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (e) => toast.error(e.message),
  });
}
