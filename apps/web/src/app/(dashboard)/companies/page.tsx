import type { Metadata } from "next";
import { CompaniesTable } from "@/features/companies/companies-table";

export const metadata: Metadata = { title: "Companies" };

export default function CompaniesPage() {
  return <CompaniesTable />;
}
