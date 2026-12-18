import type { Metadata } from "next";
import { SessionsTable } from "@/features/sessions/sessions-table";

export const metadata: Metadata = { title: "Training sessions" };

export default function SessionsPage() {
  return <SessionsTable />;
}
