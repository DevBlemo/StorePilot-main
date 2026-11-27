"use client";

import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { useState } from "react";
import {
  Shield, Monitor, BarChart3, Plus, Trash2,
  ChevronRight, ArrowLeft, Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  useRoles, useCreateRole, useUpdateRole, useDeleteRole,
  type RolePermissions,
} from "@/hooks/use-roles";
import { toast } from "@/lib/toast";

// ─── Permission Definitions ──────────────────────────────────────────────────

const posPermissions = [
  { key: "accept_payments", label: "Accept payments" },
  { key: "apply_discounts", label: "Apply discounts with restricted access" },
  { key: "change_taxes", label: "Change taxes in a sale" },
  { key: "open_cash_drawer", label: "Open cash drawer without making a sale" },
  { key: "view_receipts", label: "View all receipts" },
  { key: "perform_refunds", label: "Perform refunds" },
  { key: "reprint_receipts", label: "Reprint and resend receipts" },
  { key: "manage_items", label: "Manage items" },
  { key: "view_cost", label: "View cost of items" },
  { key: "change_settings", label: "Change settings" },
];

const backOfficePermissions = [
  { key: "view_sales_reports", label: "View sales reports" },
  { key: "cancel_receipts", label: "Cancel receipts" },
  { key: "bo_manage_items", label: "Manage items" },
  { key: "bo_view_cost", label: "View cost of items" },
  { key: "manage_employees", label: "Manage employees" },
  { key: "manage_customers", label: "Manage customers" },
  { key: "manage_features", label: "Manage feature settings" },
  { key: "manage_billing", label: "Manage billing" },
  { key: "manage_payment_types", label: "Manage payment types" },
  // Loyalty is switched off (src/lib/loyalty/status.ts): no switch to show.
  ...(LOYALTY_ENABLED ? [{ key: "manage_loyalty", label: "Manage loyalty program" }] : []),
  { key: "manage_taxes", label: "Manage taxes" },
  { key: "manage_pos_devices", label: "Manage POS devices" },
  { key: "view_expenses", label: "View expenses" },
  { key: "manage_expenses", label: "Record and edit expenses" },
  { key: "approve_expenses", label: "Approve or reject expenses" },
  { key: "manage_expense_budgets", label: "Manage expense budgets & categories" },
];

// ─── Component ───────────────────────────────────────────────────────────────

export function AccessRightsClient() {
  const { data: roles, isLoading } = useRoles();
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const deleteRole = useDeleteRole();

  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");

  // Local editable copy of the selected role's permissions
  const [editPerms, setEditPerms] = useState<RolePermissions>({
    pos_enabled: false,
    back_office_enabled: false,
    pos: [],
    back_office: [],
  });

  const selectedRole = roles?.find((r) => r.id === selectedRoleId) ?? null;

  // Select a role and initialize the edit state from its current permissions
  function selectRole(roleId: string) {
    const role = roles?.find((r) => r.id === roleId);
    if (role) {
      setEditPerms({
        pos_enabled: role.permissions.pos_enabled ?? false,
        back_office_enabled: role.permissions.back_office_enabled ?? false,
        pos: [...(role.permissions.pos ?? [])],
        back_office: [...(role.permissions.back_office ?? [])],
      });
    }
    setSelectedRoleId(roleId);
  }

  // ─── Handlers ──────────────────────────────────────────────────────────

  async function handleCreateRole() {
    if (!newRoleName.trim()) return;
    const name = newRoleName.trim();
    try {
      const created = await createRole.mutateAsync({ name });
      toast.success("Role created", { description: name });
      setNewRoleName("");
      setCreateOpen(false);
      selectRole(created.id);
    } catch (err) {
      toast.error("Couldn't create the role", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function handleSavePermissions() {
    if (!selectedRole) return;
    try {
      await updateRole.mutateAsync({
        id: selectedRole.id,
        permissions: editPerms,
      });
      toast.success("Permissions saved", { description: selectedRole.name });
      setSelectedRoleId(null);
    } catch (err) {
      toast.error("Couldn't save permissions", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function handleDeleteRole() {
    if (!selectedRole || selectedRole.is_built_in) return;
    try {
      await deleteRole.mutateAsync(selectedRole.id);
      toast.success("Role deleted", { description: selectedRole.name });
      setSelectedRoleId(null);
    } catch (err) {
      toast.error("Couldn't delete the role", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function togglePosPermission(key: string) {
    setEditPerms((prev) => ({
      ...prev,
      pos: prev.pos.includes(key)
        ? prev.pos.filter((k) => k !== key)
        : [...prev.pos, key],
    }));
  }

  function toggleBoPermission(key: string) {
    setEditPerms((prev) => ({
      ...prev,
      back_office: prev.back_office.includes(key)
        ? prev.back_office.filter((k) => k !== key)
        : [...prev.back_office, key],
    }));
  }

  // ─── Loading ───────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // ─── Role Detail / Edit View ───────────────────────────────────────────

  if (selectedRole) {
    const isOwner = selectedRole.name === "Owner";

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to roles" onClick={() => setSelectedRoleId(null)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex min-w-0 items-center gap-3 flex-1">
            <div className={`h-10 w-10 shrink-0 rounded-sm ${selectedRole.color} flex items-center justify-center`}>
              <Shield className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold text-foreground">{selectedRole.name}</h1>
              <p className="text-sm text-muted-foreground">
                {selectedRole.is_built_in ? "Built-in role" : "Custom role"}
              </p>
            </div>
          </div>
          {!selectedRole.is_built_in && (
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDeleteRole}
              disabled={deleteRole.isPending}
            >
              {deleteRole.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              Delete Role
            </Button>
          )}
        </div>

        {/* POS Access */}
        <Card>
          <CardContent className="p-4 sm:p-6 space-y-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <div className="relative shrink-0">
                <input
                  type="checkbox"
                  checked={editPerms.pos_enabled}
                  onChange={() => !isOwner && setEditPerms((p) => ({ ...p, pos_enabled: !p.pos_enabled }))}
                  className="sr-only peer"
                  disabled={isOwner}
                />
                <div className="w-10 h-6 bg-input rounded-sm peer-checked:bg-primary transition-colors" />
                <div className="absolute left-0.5 top-0.5 w-5 h-5 bg-background rounded-sm shadow peer-checked:translate-x-4 transition-transform" />
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <Monitor className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="font-semibold">POS</p>
                  <p className="text-xs text-muted-foreground">
                    Employees can log in to the app using personal PIN code
                  </p>
                </div>
              </div>
            </label>

            {editPerms.pos_enabled && (
              <div className="ml-4 space-y-2 sm:ml-14">
                {posPermissions.map((perm) => {
                  // Cashiers can never refund — the server and database
                  // refuse it whatever is ticked here — so don't offer it.
                  const locked =
                    perm.key === "perform_refunds" &&
                    selectedRole?.name.toLowerCase() === "cashier";
                  return (
                    <label key={perm.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={!locked && editPerms.pos.includes(perm.key)}
                        onChange={() => !isOwner && !locked && togglePosPermission(perm.key)}
                        disabled={isOwner || locked}
                        className="h-4 w-4 shrink-0 rounded border-input text-primary focus:ring-primary"
                      />
                      <span className="text-sm">{perm.label}</span>
                      {locked && (
                        <span className="text-xs text-muted-foreground">
                          Not available to cashiers
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Back Office Access */}
        <Card>
          <CardContent className="p-4 sm:p-6 space-y-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <div className="relative shrink-0">
                <input
                  type="checkbox"
                  checked={editPerms.back_office_enabled}
                  onChange={() => !isOwner && setEditPerms((p) => ({ ...p, back_office_enabled: !p.back_office_enabled }))}
                  className="sr-only peer"
                  disabled={isOwner}
                />
                <div className="w-10 h-6 bg-input rounded-sm peer-checked:bg-primary transition-colors" />
                <div className="absolute left-0.5 top-0.5 w-5 h-5 bg-background rounded-sm shadow peer-checked:translate-x-4 transition-transform" />
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <BarChart3 className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="font-semibold">Back Office</p>
                  <p className="text-xs text-muted-foreground">
                    Employees can log in to the back office using their email and password
                  </p>
                </div>
              </div>
            </label>

            {editPerms.back_office_enabled && (
              <div className="ml-4 space-y-2 sm:ml-14">
                {backOfficePermissions.map((perm) => (
                  <label key={perm.key} className="flex items-center gap-3 cursor-pointer py-1">
                    <input
                      type="checkbox"
                      checked={editPerms.back_office.includes(perm.key)}
                      onChange={() => !isOwner && toggleBoPermission(perm.key)}
                      disabled={isOwner}
                      className="h-4 w-4 shrink-0 rounded border-input text-primary focus:ring-primary"
                    />
                    <span className="text-sm">{perm.label}</span>
                  </label>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Save / Cancel */}
        {!isOwner && (
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setSelectedRoleId(null)}>
              Cancel
            </Button>
            <Button onClick={handleSavePermissions} disabled={updateRole.isPending}>
              {updateRole.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        )}
      </div>
    );
  }

  // ─── Roles List View ─────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Roles and permissions</h1>
          <p className="text-sm text-muted-foreground">
            Manage roles and permissions for your team
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> Add Role
        </Button>
      </div>

      {/* Roles table */}
      <Card>
        <CardContent className="p-0">
          <div className="hidden grid-cols-12 gap-4 px-4 py-3 border-b text-xs text-muted-foreground font-medium sm:grid">
            <div className="col-span-1" />
            <div className="col-span-4">Role</div>
            <div className="col-span-4">Access</div>
            <div className="col-span-2 text-right">Employees</div>
            <div className="col-span-1" />
          </div>

          {(!roles || roles.length === 0) ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No roles configured. Click &quot;Add Role&quot; to create one.
            </div>
          ) : (
            roles.map((role) => {
              const perms = role.permissions as RolePermissions;
              const accessLabel =
                perms.pos_enabled && perms.back_office_enabled
                  ? "Back office and POS"
                  : perms.pos_enabled
                  ? "POS"
                  : perms.back_office_enabled
                  ? "Back office"
                  : "No access";

              return (
                <div
                  key={role.id}
                  className="flex items-center gap-3 px-4 py-3 border-b last:border-0 hover:bg-muted/30 cursor-pointer transition-colors sm:grid sm:grid-cols-12 sm:gap-4"
                  onClick={() => selectRole(role.id)}
                >
                  <div className="shrink-0 sm:col-span-1">
                    <div className={`h-9 w-9 rounded-sm ${role.color} flex items-center justify-center`}>
                      <Shield className="h-4 w-4 text-white" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 sm:col-span-4">
                    <p className="break-words text-sm font-semibold">{role.name}</p>
                    <p className="text-xs text-muted-foreground sm:hidden">{accessLabel}</p>
                  </div>
                  <div className="hidden sm:col-span-4 sm:block">
                    <p className="text-sm text-muted-foreground">{accessLabel}</p>
                  </div>
                  <div className="shrink-0 text-right sm:col-span-2">
                    <span className="text-sm text-muted-foreground">{role.employee_count}</span>
                  </div>
                  <div className="flex shrink-0 justify-end sm:col-span-1">
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Create Role Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Role</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g. Supervisor"
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              onClick={handleCreateRole}
              disabled={!newRoleName.trim() || createRole.isPending}
            >
              {createRole.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
