import { Badge } from "@/components/ui/badge";

const TONES: Record<string, string> = {
  green: "bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-400",
  blue: "bg-sky-600/10 text-sky-700 hover:bg-sky-600/10 dark:text-sky-400",
  amber: "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-400",
  red: "bg-red-600/10 text-red-700 hover:bg-red-600/10 dark:text-red-400",
};

const MAP: Record<string, [string, keyof typeof TONES | "gray"]> = {
  DRAFT: ["Draft", "gray"],
  OPEN: ["Open", "green"],
  IN_PROGRESS: ["In progress", "blue"],
  COMPLETED: ["Completed", "blue"],
  CANCELLED: ["Cancelled", "red"],
  CONFIRMED: ["Confirmed", "green"],
  WAITLISTED: ["Waitlisted", "amber"],
  SUBMITTED: ["Awaiting approval", "amber"],
  APPROVED: ["Approved", "green"],
  REJECTED: ["Rejected", "red"],
  PENDING: ["Pending", "amber"],
  SKIPPED: ["Skipped", "gray"],
  ISSUED: ["Issued", "green"],
  REVOKED: ["Revoked", "red"],
  PARTIALLY_PAID: ["Part paid", "amber"],
  PAID: ["Paid", "green"],
  VOID: ["Void", "gray"],
  RECORDED: ["Recorded", "green"],
  REVERSED: ["Reversed", "red"],
  PENDING_REVIEW: ["Needs review", "amber"],
  ACCEPTED: ["Accepted", "green"],
  FAILED: ["Could not read", "red"],
};

export function StatusBadge({ status }: { status: string }) {
  const [label, tone] = MAP[status] ?? [status, "gray"];
  return tone === "gray" ? <Badge variant="secondary">{label}</Badge> : <Badge className={TONES[tone]}>{label}</Badge>;
}
