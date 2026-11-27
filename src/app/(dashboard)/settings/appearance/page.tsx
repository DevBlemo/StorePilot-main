import type { Metadata } from "next";
import { AppearanceClient } from "@/components/settings/appearance-client";

export const metadata: Metadata = { title: "Appearance · Settings" };

export default function AppearanceSettingsPage() {
  return <AppearanceClient />;
}
