import type { Metadata } from "next";
import { Assistant } from "@/features/assistant/assistant";

export const metadata: Metadata = { title: "Assistant" };

export default function AssistantPage() {
  return <Assistant />;
}
