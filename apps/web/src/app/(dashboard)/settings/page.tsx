import type { Metadata } from "next";
import { UsersTable } from "@/features/users/users-table";

export const metadata: Metadata = { title: "Users" };

export default function Settings() {
  return <UsersTable />;
}
