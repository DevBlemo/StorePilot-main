import type { Metadata } from "next";
import { SettingsOverviewClient } from "@/components/settings/settings-overview-client";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return <SettingsOverviewClient />;
}
