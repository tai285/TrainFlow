import type { Metadata } from "next";
import { ParticipantsTable } from "@/features/participants/participants-table";

export const metadata: Metadata = { title: "Participants" };

export default function ParticipantsPage() {
  return <ParticipantsTable />;
}
