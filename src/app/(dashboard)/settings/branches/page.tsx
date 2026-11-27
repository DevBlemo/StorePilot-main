import type { Metadata } from "next";
import { BranchesClient } from "@/components/settings/branches-client";

export const metadata: Metadata = { title: "Branches · Settings" };

export default function BranchesSettingsPage() {
  return <BranchesClient />;
}
