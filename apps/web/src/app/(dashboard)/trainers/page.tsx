import type { Metadata } from "next";
import { TrainersTable } from "@/features/trainers/trainers-table";

export const metadata: Metadata = { title: "Trainers" };

export default function TrainersPage() {
  return <TrainersTable />;
}
