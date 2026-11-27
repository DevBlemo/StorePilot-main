"use client";

import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePermissions } from "@/hooks/use-permissions";
import Link from "next/link";

interface PermissionGuardProps {
  /** The back-office permission key required (e.g. "manage_customers") */
  permission: string;
  /** What to show if access is denied */
  children: React.ReactNode;
}

/**
 * Wraps a page's content and blocks rendering if the user doesn't
 * have the required permission. Shows a friendly "no access" message.
 */
export function PermissionGuard({ permission, children }: PermissionGuardProps) {
  const { hasBo, isLoading, roleName } = usePermissions();

  // While loading permissions, show nothing (prevents flash)
  if (isLoading) return null;

  // Check permission
  if (!hasBo(permission)) {
    return (
      <div className="flex items-center justify-center py-24">
        <Card className="max-w-md w-full">
          <CardContent className="py-12 text-center">
            <ShieldX className="mx-auto h-12 w-12 text-muted-foreground/40 mb-4" />
            <h2 className="type-title text-foreground mb-2">
              Access restricted
            </h2>
            <p className="text-sm text-muted-foreground mb-1">
              Your role ({roleName}) doesn&apos;t have permission to access this page.
            </p>
            <p className="text-xs text-muted-foreground mb-6">
              Contact your administrator to update your access rights.
            </p>
            <Button asChild>
              <Link href="/overview">Go to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
