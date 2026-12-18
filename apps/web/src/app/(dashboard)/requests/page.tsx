import type { Metadata } from "next";
import { RequestsTable } from "@/features/requests/requests-table";

export const metadata: Metadata = { title: "Training requests" };

export default function RequestsPage() {
  return <RequestsTable />;
}
