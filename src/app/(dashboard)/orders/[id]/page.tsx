import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { OrderDetailClient } from "@/components/orders/order-detail-client";

export const metadata: Metadata = { title: "Order Details" };

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function OrderDetailPage({ params }: PageProps) {
  await requireFullBackOffice();
  const { id } = await params;
  return <OrderDetailClient orderId={id} />;
}
