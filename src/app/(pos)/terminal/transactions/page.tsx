import type { Metadata } from "next";
import { TransactionsScreen } from "@/components/pos/transactions-screen";

export const metadata: Metadata = { title: "Transactions" };

export default function TerminalTransactionsPage() {
  return <TransactionsScreen />;
}
