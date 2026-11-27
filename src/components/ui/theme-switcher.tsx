"use client";

import { useId } from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/hooks/use-theme";
import type { ThemePreference } from "@/lib/theme/config";
import { cn } from "@/lib/utils/cn";

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/**
 * Light / Dark / System as native radios, so arrow keys and screen readers
 * work without any extra code. `compact` is the icon-only row for tight spots
 * such as a sidebar footer.
 */
export function ThemeSwitcher({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { theme, setTheme } = useTheme();
  // Per instance: two switchers sharing a name would be one radio group to the
  // browser, and checking one would uncheck the other.
  const groupName = useId();

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn(
        compact ? "inline-grid grid-cols-3 gap-1" : "grid grid-cols-3 gap-2",
        className
      )}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <label key={value} title={compact ? label : undefined} className="relative">
          <input
            type="radio"
            name={groupName}
            value={value}
            checked={theme === value}
            onChange={() => setTheme(value)}
            aria-label={compact ? label : undefined}
            className="peer sr-only"
          />
          <span
            className={cn(
              "flex cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              "peer-checked:border-primary peer-checked:bg-accent peer-checked:text-foreground",
              "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
              compact ? "h-8 w-8" : "h-16 flex-col gap-1.5 text-sm font-medium"
            )}
          >
            <Icon className={compact ? "h-4 w-4" : "h-5 w-5"} />
            {!compact && label}
          </span>
        </label>
      ))}
    </div>
  );
}

/** The current state in words, for the line under a full-size switcher. */
export function ThemeHint({ className }: { className?: string }) {
  const { theme, resolvedTheme } = useTheme();
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {theme === "system"
        ? `Following your device's setting, which is ${resolvedTheme} right now.`
        : "Saved on this device, and kept after you sign out."}
    </p>
  );
}

/** The same choice as a submenu, for the account menus. */
export function ThemeMenuSub() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const TriggerIcon = resolvedTheme === "dark" ? Moon : Sun;

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <TriggerIcon className="mr-2 h-4 w-4" />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => setTheme(value as ThemePreference)}
        >
          {OPTIONS.map(({ value, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon className="mr-2 h-4 w-4" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
