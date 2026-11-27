import { requireFullBackOffice } from "@/lib/auth/guard";
import type { Metadata } from "next";
import { CategoriesPageClient } from "@/components/products/categories-page-client";

export const metadata: Metadata = {
  title: "Categories",
};

export default async function CategoriesPage() {
  await requireFullBackOffice();
  return <CategoriesPageClient />;
}
