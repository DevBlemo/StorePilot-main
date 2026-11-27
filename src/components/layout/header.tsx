"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Menu,
  Wifi,
  WifiOff,
  ChevronDown,
  LogOut,
  User,
  Building2,
  Eye,
  PanelLeftClose,
  PanelLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { BellNavIcon } from "@/components/ui/nav-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/stores/auth-store";
import { usePermissions } from "@/hooks/use-permissions";
import { signOutAction } from "@/lib/auth/actions";
import { clearAllTerminalState } from "@/lib/pos/terminal-persistence";
import { ViewAsDialog } from "@/components/layout/view-as-dialog";
import { BranchSwitcher } from "@/components/layout/branch-switcher";
import { ThemeMenuSub } from "@/components/ui/theme-switcher";

interface HeaderProps {
  onToggleSidebar?: () => void;
  onToggleMobileSidebar?: () => void;
  sidebarCollapsed?: boolean;
}

export function Header({
  onToggleSidebar,
  onToggleMobileSidebar,
  sidebarCollapsed,
}: HeaderProps) {
  const user = useAuthStore((s) => s.user);
  const organisation = useAuthStore((s) => s.organisation);
  const { isOrgAdmin } = usePermissions();
  const [viewAsOpen, setViewAsOpen] = useState(false);

  const initials = user
    ? `${user.first_name[0] ?? ""}${user.last_name[0] ?? ""}`.toUpperCase()
    : "?";
  const fullName = user ? `${user.first_name} ${user.last_name}` : "User";

  return (
    <header className="flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {/* Mobile menu button */}
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 lg:hidden"
          onClick={onToggleMobileSidebar}
        >
          <Menu className="h-5 w-5" />
          <span className="sr-only">Toggle menu</span>
        </Button>

        {/* Desktop sidebar toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="hidden lg:flex"
          onClick={onToggleSidebar}
        >
          {sidebarCollapsed ? (
            <PanelLeft className="h-5 w-5" />
          ) : (
            <PanelLeftClose className="h-5 w-5" />
          )}
          <span className="sr-only">Toggle sidebar</span>
        </Button>

        <BranchSwitcher />
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <SyncIndicator status="synced" />

        <Button variant="ghost" size="icon" className="relative">
          <BellNavIcon />
          <span className="sr-only">Notifications</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex items-center gap-2 px-2">
              <Avatar className="h-8 w-8 rounded-md">
                {user?.avatar_url && (
                  <AvatarImage src={user.avatar_url} alt={fullName} />
                )}
                {/* A dark initials tile, as in ReelsFrame — the green is kept
                    for actions and the active item. */}
                <AvatarFallback className="rounded-md bg-foreground text-xs font-semibold text-background">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <ChevronDown className="h-3 w-3 opacity-50 hidden sm:block" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium break-words">{fullName}</p>
                <p className="text-xs text-muted-foreground break-all">
                  {user?.email ?? ""}
                </p>
                {organisation && (
                  <p className="text-xs text-muted-foreground pt-1 border-t border-border mt-1">
                    {organisation.name}
                  </p>
                )}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile" className="cursor-pointer">
                <User className="mr-2 h-4 w-4" />
                Profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/organisation" className="cursor-pointer">
                <Building2 className="mr-2 h-4 w-4" />
                Organisation
              </Link>
            </DropdownMenuItem>
            <ThemeMenuSub />
            {isOrgAdmin && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault();
                    setViewAsOpen(true);
                  }}
                  className="cursor-pointer"
                >
                  <Eye className="mr-2 h-4 w-4" />
                  View as…
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            {/* Signing out of the back office signs out the device: no till
                state (cashier, carts) is left behind for the next account. */}
            <form action={signOutAction} onSubmit={() => clearAllTerminalState()}>
              <button
                type="submit"
                className="relative flex w-full cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-destructive outline-none transition-colors hover:bg-accent focus:bg-accent"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </form>
          </DropdownMenuContent>
        </DropdownMenu>

        {isOrgAdmin && (
          <ViewAsDialog open={viewAsOpen} onOpenChange={setViewAsOpen} />
        )}
      </div>
    </header>
  );
}

function SyncIndicator({ status }: { status: "synced" | "pending" | "offline" }) {
  const config = {
    synced: { icon: Wifi, label: "Synced", variant: "success" as const },
    pending: { icon: Wifi, label: "Syncing...", variant: "warning" as const },
    offline: { icon: WifiOff, label: "Offline", variant: "destructive" as const },
  };
  const { icon: Icon, label, variant } = config[status];

  return (
    <Badge variant={variant} className="hidden sm:flex gap-1 cursor-default">
      <Icon className="h-3 w-3" />
      {label}
    </Badge>
  );
}
