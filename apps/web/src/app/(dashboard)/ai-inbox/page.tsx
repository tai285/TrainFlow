import type { Metadata } from "next";
import { AiInbox } from "@/features/ai/ai-inbox";

export const metadata: Metadata = { title: "AI inbox" };

export default function AiInboxPage() {
  return <AiInbox />;
}
