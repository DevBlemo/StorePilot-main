"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import { adminRevokeOverrideAction } from "@/lib/admin/actions";
import type { Branch, CapabilityOverride } from "@/types/database";

export function OverridesTable({
  overrides,
  branches,
}: {
  overrides: CapabilityOverride[];
  branches: Branch[];
}) {
  const branchById = new Map(branches.map((b) => [b.id, b]));

  if (overrides.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
        No overrides have been granted to this org.
      </p>
    );
  }

  // overflow-hidden was clipping the wide columns with no way to reach them;
  // -x-auto scrolls instead, and the rounded border still clips the corners.
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-xl text-sm">
        <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Capability</th>
            <th className="px-3 py-2 font-medium">Scope</th>
            <th className="px-3 py-2 font-medium">Value</th>
            <th className="px-3 py-2 font-medium">Reason</th>
            <th className="px-3 py-2 font-medium">Expires</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {overrides.map((o) => (
            <Row key={o.id} override={o} branchById={branchById} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({
  override,
  branchById,
}: {
  override: CapabilityOverride;
  branchById: Map<string, Branch>;
}) {
  // Pending, spinner and the outcome toast are owned by the dialog
  // (DestructiveConfirmDialog manages its own transition). Local state here
  // is just the open/close gate.
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isActive =
    override.revoked_at === null &&
    (override.expires_at === null || new Date(override.expires_at) > new Date());

  const branchName =
    override.branch_id && branchById.get(override.branch_id)?.name;

  return (
    <tr className="hover:bg-accent/20">
      <td className="px-3 py-2 font-mono text-xs">
        {override.capability_key}
      </td>
      <td className="px-3 py-2">
        {override.scope === "org" ? (
          <Badge variant="outline">org</Badge>
        ) : (
          <span title={override.branch_id ?? ""}>
            <Badge variant="secondary">branch</Badge>
            <span className="ml-1 text-xs text-muted-foreground">
              {branchName ?? override.branch_id?.slice(0, 8)}
            </span>
          </span>
        )}
      </td>
      <td className="px-3 py-2 font-mono text-xs">
        {JSON.stringify(override.value)}
      </td>
      <td className="px-3 py-2 text-xs">{override.reason}</td>
      <td className="px-3 py-2 text-xs text-muted-foreground">
        {override.expires_at
          ? new Date(override.expires_at).toLocaleDateString()
          : "N/A"}
      </td>
      <td className="px-3 py-2">
        {override.revoked_at ? (
          <Badge variant="outline" className="text-muted-foreground">
            revoked
          </Badge>
        ) : isActive ? (
          <Badge variant="secondary">active</Badge>
        ) : (
          <Badge variant="outline">expired</Badge>
        )}
      </td>
      <td className="px-3 py-2 text-right">
        {!override.revoked_at && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmOpen(true)}
              title="Revoke override"
            >
              <X className="h-4 w-4" />
            </Button>
            <DestructiveConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title={`Revoke override on ${override.capability_key}?`}
              description={
                <>
                  <p>
                    The capability resolver will stop applying this override
                    immediately. The affected org/branch falls back to its
                    plan&apos;s value for{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono">
                      {override.capability_key}
                    </code>
                    .
                  </p>
                  <p>
                    The row stays for audit; you can grant a fresh override
                    later if needed.
                  </p>
                </>
              }
              confirmationText={override.capability_key}
              confirmationLabel="Type the capability key to confirm"
              confirmLabel="Revoke override"
              successTitle="Override revoked"
              errorTitle="Couldn't revoke the override"
              onConfirm={async ({ reason }) =>
                adminRevokeOverrideAction(override.id, reason || null)
              }
            />
          </>
        )}
      </td>
    </tr>
  );
}
