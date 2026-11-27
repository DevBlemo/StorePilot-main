import type { CSSProperties, ReactElement } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * The owner's Streamline icons (public/icons/nav, shared with ReelsFrame),
 * drawn in the current text colour from each file's own shape via the
 * `icon-mask` utility — so they follow the theme and turn green on the
 * active nav item, exactly like Lucide icons. Same props as a Lucide icon,
 * so they drop into the sidebar's icon slots unchanged.
 */
export type NavIcon = (props: { className?: string }) => ReactElement;

function streamline(file: string): NavIcon {
  function Icon({ className }: { className?: string }) {
    return (
      <span
        aria-hidden
        className={cn("icon-mask size-5", className)}
        style={{ "--icon": `url(/icons/nav/${file}.png)` } as CSSProperties}
      />
    );
  }
  Icon.displayName = `NavIcon(${file})`;
  return Icon;
}

export const HomeNavIcon = streamline("home");
export const CustomersNavIcon = streamline("clients");
export const InsightsNavIcon = streamline("insights");
export const SettingsNavIcon = streamline("settings");
export const BellNavIcon = streamline("notification-bell");
export const ProfileNavIcon = streamline("user-profile");
export const CollapseNavIcon = streamline("collapse");
