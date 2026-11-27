import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { PODetailClient } from "@/components/inventory/po-detail-client";

export const metadata: Metadata = { title: "Purchase Order Details" };

interface PageProps { params: Promise<{ id: string }> }

export default async function PODetailPage({ params }: PageProps) {
  await requireFullBackOffice();
  const { id } = await params;
  return <PODetailClient poId={id} />;
}
