import type { Metadata } from "next";
import { OlderTransactionsScreen } from "@/components/pos/older-transactions-screen";

export const metadata: Metadata = { title: "Older sales" };

export default function TerminalOlderSalesPage() {
  return <OlderTransactionsScreen />;
}
