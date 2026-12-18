import type { Metadata } from "next";
import { CoursesTable } from "@/features/courses/courses-table";

export const metadata: Metadata = { title: "Courses" };

export default function CoursesPage() {
  return <CoursesTable />;
}
