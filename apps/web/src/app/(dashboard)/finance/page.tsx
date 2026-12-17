import type { Metadata } from "next";
import { InvoicesTable } from "@/features/finance/invoices-table";

export const metadata: Metadata = { title: "Finance" };

export default function Finance() {
  return <InvoicesTable />;
}
