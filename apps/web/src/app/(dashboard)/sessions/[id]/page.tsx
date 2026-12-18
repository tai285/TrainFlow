import type { Metadata } from "next";
import { SessionDetail } from "@/features/sessions/session-detail";

export const metadata: Metadata = { title: "Session details" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SessionDetail id={id} />;
}
