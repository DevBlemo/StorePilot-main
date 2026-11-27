import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { evaluateAdminMfa } from "@/lib/admin/guard";
import { AdminLoginForm } from "@/components/admin/admin-login-form";
import { adminPath } from "@/lib/admin/paths";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Admin sign-in page.
 *
 * If the visitor is already authenticated AND a platform admin AND has
 * fresh MFA, skip the login screen entirely — send them to /admin.
 * Anyone else gets the form.
 */
export default async function AdminLoginPage() {
  const state = await evaluateAdminMfa();
  if (state.ok) redirect(adminPath());

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in to StorePilot Admin</CardTitle>
      </CardHeader>
      <CardContent>
        <AdminLoginForm />
      </CardContent>
    </Card>
  );
}
