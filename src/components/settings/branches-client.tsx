"use client";

import { useState } from "react";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  PowerOff,
  XCircle,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { BranchFormDialog } from "@/components/settings/branch-form-dialog";
import { useBranches, useSetBranchActive } from "@/hooks/use-branches";
import { useAuthStore } from "@/stores/auth-store";
import { usePermissions } from "@/hooks/use-permissions";
import { toast } from "@/lib/toast";
import type { Branch } from "@/types/database";

export function BranchesClient() {
  const { data: branches, isLoading } = useBranches();
  const org = useAuthStore((s) => s.organisation);
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const { isOrgAdmin, roleName } = usePermissions();
  const setActive = useSetBranchActive();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Branch | null>(null);

  const max = org?.features?.max_branches ?? 1;
  const used = branches?.length ?? 0;
  const atLimit = used >= max;

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(branch: Branch) {
    setEditing(branch);
    setFormOpen(true);
  }

  async function handleToggleActive(branch: Branch) {
    try {
      const result = await setActive.mutateAsync({
        id: branch.id,
        isActive: !branch.is_active,
      });
      toast.success(
        branch.is_active ? "Branch deactivated" : "Branch activated",
        { description: result.message ?? branch.name }
      );
    } catch (err) {
      toast.error(
        branch.is_active
          ? "Couldn't deactivate the branch"
          : "Couldn't activate the branch",
        {
          description:
            err instanceof Error ? err.message : "Failed to update branch",
        }
      );
    } finally {
      setConfirmTarget(null);
    }
  }

  return (
    <div>
      <SettingsPageHeader
        title="Branches"
        description="Locations where you sell. Each branch has its own inventory, staff, and shifts."
      />

      <div className="space-y-4">
        {/* Header row: usage + add button */}
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">
                  {used} / {max} branches
                </p>
                <p className="text-xs text-muted-foreground">
                  {atLimit
                    ? "Plan limit reached. Upgrade to add more."
                    : "Raise this limit by upgrading your plan."}
                </p>
              </div>
            </div>

            {isOrgAdmin ? (
              <Button
                size="sm"
                onClick={openCreate}
                disabled={atLimit}
                title={
                  atLimit
                    ? `Your plan allows up to ${max} branch${max === 1 ? "" : "es"}`
                    : undefined
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Branch
              </Button>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-input bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5" />
                <span>
                  Your role ({roleName}) can&apos;t manage branches
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* List */}
        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : branches && branches.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {branches.map((b) => {
              const isCurrent = currentBranch?.id === b.id;
              return (
                <Card
                  key={b.id}
                  className={isCurrent ? "border-primary/50" : undefined}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{b.name}</CardTitle>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {isCurrent && (
                          <Badge variant="secondary" className="text-[10px]">
                            Current
                          </Badge>
                        )}
                        <Badge
                          variant={b.is_active ? "success" : "destructive"}
                          className="text-[10px]"
                        >
                          {b.is_active ? (
                            <CheckCircle2 className="mr-1 h-3 w-3" />
                          ) : (
                            <XCircle className="mr-1 h-3 w-3" />
                          )}
                          {b.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </div>
                    </div>
                    <CardDescription className="text-xs">
                      Created {new Date(b.created_at).toLocaleDateString()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    <div className="space-y-1.5 text-sm">
                      {b.address && (
                        <div className="flex items-start gap-2 text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                          <span>{b.address}</span>
                        </div>
                      )}
                      {b.phone && (
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Phone className="h-3.5 w-3.5 shrink-0" />
                          <span>{b.phone}</span>
                        </div>
                      )}
                      {b.email && (
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span>{b.email}</span>
                        </div>
                      )}
                      {!b.address && !b.phone && !b.email && (
                        <p className="text-xs text-muted-foreground italic">
                          No contact details on file
                        </p>
                      )}
                    </div>

                    {isOrgAdmin && (
                      <div className="flex items-center gap-2 border-t pt-3">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => openEdit(b)}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => setConfirmTarget(b)}
                          disabled={setActive.isPending}
                        >
                          {b.is_active ? (
                            <>
                              <PowerOff className="mr-1.5 h-3.5 w-3.5" />
                              Deactivate
                            </>
                          ) : (
                            <>
                              <Power className="mr-1.5 h-3.5 w-3.5" />
                              Activate
                            </>
                          )}
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Building2 />}
            title="No branches found"
            description="A main branch is normally created during onboarding."
            actions={
              isOrgAdmin ? (
                <Button onClick={openCreate}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add branch
                </Button>
              ) : undefined
            }
          />
        )}
      </div>

      {/* Add / edit dialog — only rendered for admins */}
      {isOrgAdmin && (
        <BranchFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          branch={editing}
        />
      )}

      {/* Confirm activate/deactivate */}
      <Dialog
        open={!!confirmTarget}
        onOpenChange={(o) => !o && setConfirmTarget(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirmTarget?.is_active ? "Deactivate branch?" : "Activate branch?"}
            </DialogTitle>
            <DialogDescription>
              {confirmTarget?.is_active ? (
                <>
                  <span className="font-medium text-foreground">
                    {confirmTarget?.name}
                  </span>{" "}
                  will be hidden from staff pickers and new orders. Existing data
                  is preserved and you can reactivate at any time.
                </>
              ) : (
                <>
                  <span className="font-medium text-foreground">
                    {confirmTarget?.name}
                  </span>{" "}
                  will become available to staff and POS terminals again.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmTarget(null)}
              disabled={setActive.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={confirmTarget?.is_active ? "destructive" : "default"}
              onClick={() => confirmTarget && handleToggleActive(confirmTarget)}
              disabled={setActive.isPending}
            >
              {setActive.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {confirmTarget?.is_active ? "Deactivate" : "Activate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
