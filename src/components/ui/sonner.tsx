"use client";

import {
  CircleCheck,
  Info,
  Loader2,
  OctagonAlert,
  TriangleAlert,
  X,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/hooks/use-theme";

/**
 * The one toast surface for the whole app, mounted once in the root layout.
 *
 * Trigger toasts with `toast` from "@/lib/toast" — never import "sonner"
 * directly — so every message across the platform shares this look, this
 * position and these durations. Styled from the theme tokens rather than
 * sonner's own palette, so it follows light/dark with the rest of the UI.
 */
export function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme();

  return (
    <Sonner
      theme={resolvedTheme}
      position="top-right"
      closeButton
      visibleToasts={4}
      duration={5000}
      offset={16}
      mobileOffset={12}
      icons={{
        success: <CircleCheck className="h-5 w-5 text-success" />,
        error: <OctagonAlert className="h-5 w-5 text-destructive" />,
        warning: <TriangleAlert className="h-5 w-5 text-warning" />,
        info: <Info className="h-5 w-5 text-info" />,
        loading: (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ),
        close: <X className="h-3.5 w-3.5" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group !w-full !items-start !gap-3 !rounded-lg !border !border-border !bg-popover !p-4 !text-popover-foreground !shadow-md !font-sans",
          title: "!text-sm !font-semibold !leading-snug",
          description: "!text-sm !leading-snug !text-muted-foreground",
          icon: "!mt-0.5 !h-5 !w-5 !shrink-0",
          actionButton:
            "!rounded-sm !bg-primary !px-3 !text-xs !font-medium !text-primary-foreground",
          cancelButton:
            "!rounded-md !bg-muted !px-3 !text-xs !font-medium !text-muted-foreground",
          closeButton:
            "!left-auto !right-1 !top-1 !translate-x-0 !translate-y-0 !border-0 !bg-transparent !text-muted-foreground hover:!bg-muted hover:!text-foreground",
        },
      }}
      {...props}
    />
  );
}
