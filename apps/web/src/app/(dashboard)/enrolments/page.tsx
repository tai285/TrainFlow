import type { Metadata } from "next";
import { EnrolmentsTable } from "@/features/enrolments/enrolments-table";

export const metadata: Metadata = { title: "Enrolments" };

export default function EnrolmentsPage() {
  return <EnrolmentsTable />;
}
