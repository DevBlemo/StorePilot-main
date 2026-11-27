import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { ProductDetailClient } from "@/components/products/product-detail-client";

export const metadata: Metadata = {
  title: "Product Details",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ProductDetailPage({ params }: PageProps) {
  await requireFullBackOffice();
  const { id } = await params;
  return <ProductDetailClient productId={id} />;
}
