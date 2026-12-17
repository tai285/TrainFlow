import type { Metadata } from "next";
import { CertificatesTable } from "@/features/certificates/certificates-table";

export const metadata: Metadata = { title: "Certificates" };

export default function Certificates() {
  return <CertificatesTable />;
}
