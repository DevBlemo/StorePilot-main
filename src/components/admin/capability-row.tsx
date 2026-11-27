"use client";

import { useState, useTransition } from "react";
import { MoreHorizontal, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import { adminUpdateCapabilityAction } from "@/lib/admin/actions";
import { toast } from "@/lib/toast";
import type { Capability } from "@/types/database";

export function CapabilityRow({ capability }: { capability: Capability }) {
  const [pending, startTransition] = useTransition();
  const [archiveOpen, setArchiveOpen] = useState(false);

  const toggle = (patch: Partial<Capability>, successTitle: string) => {
    startTransition(async () => {
      const res = await adminUpdateCapabilityAction(
        capability.key,
        patch as Parameters<typeof adminUpdateCapabilityAction>[1]
      );
      if (!res.ok) {
        toast.error("Couldn't update the capability", {
          description: res.error,
        });
        return;
      }
      toast.success(successTitle, { description: capability.label });
    });
  };

  return (
    <tr className="hover:bg-accent/20">
      <td className="px-4 py-2 align-top">
        <div className="font-medium">{capability.label}</div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {capability.key}
        </div>
        {capability.description && (
          <div className="mt-0.5 text-xs text-muted-foreground">
            {capability.description}
          </div>
        )}
      </td>
      <td className="px-4 py-2 align-top">
        <Badge variant="outline">{capability.type}</Badge>
        {capability.type === "quota" && capability.quota_period && (
          <div className="mt-1 text-[11px] text-muted-foreground">
            {capability.quota_period}
            {capability.quota_unit ? ` · ${capability.quota_unit}` : ""}
          </div>
        )}
      </td>
      <td className="px-4 py-2 align-top font-mono text-xs">
        {JSON.stringify(capability.default_value)}
      </td>
      <td className="px-4 py-2 align-top">
        <Badge variant="secondary">{capability.scope}</Badge>
      </td>
      <td className="px-4 py-2 align-top">
        <div className="flex flex-wrap gap-1">
          {capability.is_active ? (
            <Badge variant="secondary">active</Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              archived
            </Badge>
          )}
          {capability.is_beta && (
            <Badge className="bg-warning-subtle text-warning hover:bg-warning-subtle">
              beta
            </Badge>
          )}
        </div>
      </td>
      <td className="px-4 py-2 text-right align-top">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" disabled={pending}>
              {pending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <MoreHorizontal className="h-4 w-4" />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() =>
                toggle(
                  { is_beta: !capability.is_beta },
                  capability.is_beta
                    ? "Capability marked stable"
                    : "Capability marked beta"
                )
              }
            >
              {capability.is_beta ? "Mark stable" : "Mark beta"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {capability.is_active ? (
              <DropdownMenuItem
                onClick={() => setArchiveOpen(true)}
                className="text-destructive focus:text-destructive"
              >
                Archive…
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onClick={() =>
                  toggle({ is_active: true }, "Capability restored")
                }
              >
                Restore
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <DestructiveConfirmDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          title={`Archive capability "${capability.label}"?`}
          description={
            <>
              <p>
                Marks{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">
                  {capability.key}
                </code>{" "}
                as inactive. The resolver will stop returning it for every
                customer, and any plan that grants it will silently fall back
                to the capability default.
              </p>
              <p>
                Existing plan_capability rows + overrides stay intact, so
                restoring later brings everything back. But while archived,
                gated UI and quotas disappear for every customer.
              </p>
            </>
          }
          confirmationText={capability.key}
          confirmationLabel="Type the capability key to confirm"
          confirmLabel="Archive capability"
          successTitle="Capability archived"
          errorTitle="Couldn't archive the capability"
          onConfirm={async ({ reason }) => {
            const res = await adminUpdateCapabilityAction(capability.key, {
              is_active: false,
            });
            if (!res.ok) return res;
            // adminUpdateCapabilityAction doesn't yet capture a reason
            // — log it locally for now via the audit metadata when we
            // add a reason-aware variant. Silently ignore for this dialog.
            void reason;
            return res;
          }}
        />
      </td>
    </tr>
  );
}
