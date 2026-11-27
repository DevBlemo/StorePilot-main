import { requirePermission } from "@/lib/auth/guard";
import { SettingsBackLink, SettingsNav } from "@/components/settings/settings-nav";

/**
 * Settings layout — server component. Gates every settings sub-route on
 * "manage_features" before any HTML is rendered. Sub-pages don't need to
 * re-check the permission since this layout wraps them all.
 */
export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePermission("manage_features");

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Phones: the All settings page is the menu. */}
      <aside className="hidden lg:sticky lg:top-4 lg:block lg:self-start">
        <div className="mb-3 px-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Settings
          </h2>
        </div>
        <SettingsNav />
      </aside>
      <div className="min-w-0 space-y-4">
        <SettingsBackLink />
        {children}
      </div>
    </div>
  );
}
