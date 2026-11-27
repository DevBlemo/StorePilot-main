"use client";

import { Eye, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth-store";

/**
 * Sticky banner shown across the top of the dashboard whenever the Owner
 * has activated a "View as ___" preview. Single click to exit and return
 * to the real role.
 */
export function ViewAsBanner() {
  const impersonatedRole = useAuthStore((s) => s.impersonatedRole);
  const setImpersonatedRole = useAuthStore((s) => s.setImpersonatedRole);

  if (!impersonatedRole) return null;

  return (
    <div className="flex items-center justify-between gap-3 border-b border-warning/30 bg-warning-subtle px-3 py-2 text-warning sm:px-4">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <Eye className="h-4 w-4 shrink-0" />
        <span>
          Previewing as <span className="font-semibold">{impersonatedRole}</span>
          . Your real session is unchanged.
        </span>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="shrink-0 bg-background hover:bg-background/80"
        onClick={() => setImpersonatedRole(null)}
      >
        <X className="mr-1 h-3.5 w-3.5" />
        Exit preview
      </Button>
    </div>
  );
}
