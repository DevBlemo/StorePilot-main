import { redirect } from "next/navigation";

/**
 * The Features page is gone: none of its switches changed anything in the
 * app. Plan limits it showed live on Subscription. Old links land on the
 * settings overview.
 */
export default function FeaturesSettingsPage() {
  redirect("/settings");
}
