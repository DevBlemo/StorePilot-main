import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

/**
 * Tags — soft 8px corners and a hairline, quiet tinted grounds from the
 * status tokens. Success is teal, deliberately not the brand green, so a
 * "Completed" tag never reads as decoration.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1 [&_svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-accent text-brand-text",
        secondary: "border-border bg-secondary text-muted-foreground",
        destructive: "border-transparent bg-danger-subtle text-destructive",
        outline: "border-border bg-card text-foreground",
        success: "border-transparent bg-success-subtle text-success",
        warning: "border-transparent bg-warning-subtle text-warning",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
