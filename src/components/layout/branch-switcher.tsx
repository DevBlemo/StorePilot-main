"use client";

import Link from "next/link";
import {
  Building2,
  Check,
  ChevronDown,
  Layers,
  Lock,
  Settings as SettingsIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/stores/auth-store";
import { useBranches } from "@/hooks/use-branches";
import { usePermissions } from "@/hooks/use-permissions";

/**
 * Branch context picker — sits in the header.
 *
 * Org admins see a dropdown with "All Branches" + every active branch.
 * Non-admins are pinned to their home branch and see a read-only badge.
 *
 * Selection persists via the auth-store's persist middleware (localStorage).
 */
export function BranchSwitcher() {
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const setCurrentBranch = useAuthStore((s) => s.setCurrentBranch);
  const { isOrgAdmin } = usePermissions();
  const { data: branches } = useBranches();

  // Hide inactive branches from the picker — except keep the currently
  // selected one visible so the admin can see they're scoped to a now-
  // deactivated location and switch out of it.
  const visible =
    branches?.filter((b) => b.is_active || b.id === currentBranch?.id) ?? [];

  if (!isOrgAdmin) {
    return (
      <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-input bg-muted/30 px-2 py-1.5 text-xs text-muted-foreground sm:gap-2 sm:px-3">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        <Building2 className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
        <span className="max-w-[100px] truncate text-foreground sm:max-w-[160px]">
          {currentBranch?.name ?? "No branch"}
        </span>
      </div>
    );
  }

  const triggerLabel = currentBranch?.name ?? "All Branches";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Visible at every breakpoint. On very small screens the label
            truncates hard so the switcher fits alongside the hamburger,
            notifications, and avatar without overflow. */}
        <Button variant="outline" size="sm" className="flex min-w-0 gap-1.5 px-2 sm:gap-2 sm:px-3">
          {currentBranch ? (
            <Building2 className="h-4 w-4 shrink-0" />
          ) : (
            <Layers className="h-4 w-4 shrink-0" />
          )}
          <span className="max-w-[90px] truncate sm:max-w-[160px]">
            {triggerLabel}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>Switch view</DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem
          onSelect={() => setCurrentBranch(null)}
          className="flex items-start gap-2"
        >
          <Layers className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex flex-1 flex-col">
            <span className="text-sm font-medium">All Branches</span>
            <span className="text-xs text-muted-foreground">
              Org-wide consolidated view
            </span>
          </div>
          {currentBranch === null && (
            <Check className="mt-0.5 h-4 w-4 text-primary" />
          )}
        </DropdownMenuItem>

        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Branches
        </DropdownMenuLabel>

        {visible.length === 0 ? (
          <DropdownMenuItem disabled>
            <span className="text-xs text-muted-foreground">
              No branches yet
            </span>
          </DropdownMenuItem>
        ) : (
          visible.map((branch) => (
            <DropdownMenuItem
              key={branch.id}
              onSelect={() => setCurrentBranch(branch)}
              className="flex items-start gap-2"
            >
              <Building2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex flex-1 flex-col min-w-0">
                <span className="text-sm font-medium truncate">
                  {branch.name}
                </span>
                {branch.address && (
                  <span className="text-xs text-muted-foreground truncate">
                    {branch.address}
                  </span>
                )}
              </div>
              {currentBranch?.id === branch.id && (
                <Check className="mt-0.5 h-4 w-4 text-primary" />
              )}
            </DropdownMenuItem>
          ))
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            href="/settings/branches"
            className="flex w-full cursor-pointer items-center"
          >
            <SettingsIcon className="mr-2 h-4 w-4" />
            <span className="text-sm">Manage branches</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
