import type { Metadata } from "next";
import { NotificationsClient } from "@/components/settings/notifications-client";

export const metadata: Metadata = { title: "Notifications · Settings" };

export default function NotificationsSettingsPage() {
  return <NotificationsClient />;
}
