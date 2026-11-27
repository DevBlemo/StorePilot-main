import type { Metadata } from "next";
import { DataExportClient } from "@/components/settings/data-export-client";

export const metadata: Metadata = { title: "Data Export · Settings" };

export default function DataExportSettingsPage() {
  return <DataExportClient />;
}
