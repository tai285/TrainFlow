import { Badge } from "@/components/ui/badge";
import type { CompanyStatus } from "@/lib/types";

export function CompanyStatusBadge({ status }: { status: CompanyStatus }) {
  return status === "ACTIVE" ? (
    <Badge className="bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-400">Active</Badge>
  ) : (
    <Badge variant="secondary">Archived</Badge>
  );
}
