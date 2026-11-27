import type { Metadata } from "next";
import { RestockScreen } from "@/components/pos/restock-screen";

export const metadata: Metadata = { title: "Restock list" };

export default function TerminalRestockPage() {
  return <RestockScreen />;
}
