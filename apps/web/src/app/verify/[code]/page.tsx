import type { Metadata } from "next";
import { VerifyCertificate } from "@/features/certificates/verify-certificate";

export const metadata: Metadata = { title: "Verify certificate" };

export default async function Verify({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <VerifyCertificate code={code} />;
}
