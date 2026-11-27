"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Plus, Loader2, Mail, Phone, Lock,
  MoreVertical, UserX, KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStaff, useUpdateStaffRole, useUpdateStaffPin, useClearStaffPin, useDeactivateStaff, useReactivateStaff } from "@/hooks/use-staff";
import { useRoles } from "@/hooks/use-roles";
import { useAuthStore } from "@/stores/auth-store";
import { InviteEmployeeDialog } from "@/components/employees/invite-employee-dialog";
import { toast } from "@/lib/toast";
import type { UserRole } from "@/types/database";
import { Building2, Layers } from "lucide-react";

// Keys are lowercased. Look up with member.role.toLowerCase().
const roleColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  owner: "destructive",
  super_admin: "destructive",
  admin: "default",
  administrator: "default",
  manager: "warning",
  cashier: "success",
  accountant: "secondary",
};

const roleLabels: Record<string, string> = {
  owner: "Owner",
  super_admin: "Owner",
  admin: "Administrator",
  administrator: "Administrator",
  manager: "Manager",
  cashier: "Cashier",
  accountant: "Accountant",
};

function isOwnerRole(role: string | null | undefined): boolean {
  return (role ?? "").toLowerCase() === "owner";
}

export function EmployeeListClient() {
  const currentBranch = useAuthStore((s) => s.currentBranch);
  const { data: staff, isLoading } = useStaff();
  const { data: customRoles } = useRoles();
  const updateRole = useUpdateStaffRole();
  const updatePin = useUpdateStaffPin();
  const clearPin = useClearStaffPin();
  const deactivate = useDeactivateStaff();
  const reactivate = useReactivateStaff();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [editingPin, setEditingPin] = useState<string | null>(null);
  const [pinValue, setPinValue] = useState("");

  const activeStaff = staff?.filter((s) => s.is_active) ?? [];
  const inactiveStaff = staff?.filter((s) => !s.is_active) ?? [];

  function staffName(userId: string) {
    const m = staff?.find((s) => s.id === userId);
    return m ? `${m.first_name} ${m.last_name}` : undefined;
  }

  function handleSavePin(userId: string) {
    if (pinValue.length === 4) {
      updatePin.mutate(
        { id: userId, pin: pinValue },
        {
          onSuccess: () =>
            toast.success("POS PIN saved", { description: staffName(userId) }),
          onError: (err) =>
            toast.error("Couldn't save the POS PIN", {
              description: err.message,
            }),
        }
      );
      setEditingPin(null);
      setPinValue("");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Staff</h1>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-1.5">
            {currentBranch
              ? `Team at ${currentBranch.name}`
              : "Team across every branch"}
            <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
              {currentBranch ? (
                <Building2 className="h-3 w-3" />
              ) : (
                <Layers className="h-3 w-3" />
              )}
              {currentBranch?.name ?? "All Branches"}
            </span>
          </p>
        </div>
        <Button size="sm" onClick={() => setInviteOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> Add Employee
        </Button>
      </div>

      {/* Stats */}
      {staff && staff.length > 0 && (
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span>{activeStaff.length} active</span>
          {inactiveStaff.length > 0 && (
            <button
              onClick={() => setShowInactive(!showInactive)}
              className="text-primary-foreground bg-primary hover:bg-primary-strong px-2 py-1 rounded cursor-pointer"
            >
              {inactiveStaff.length} inactive {showInactive ? "(hide)" : "(show)"}
            </button>
          )}
        </div>
      )}

      {/* Employee list */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : activeStaff.length === 0 ? (
        <EmptyState
          illustration="clients-empty.png"
          title="No employees yet"
          description="You are the only user. Add employees to manage your team."
          actions={
            <Button onClick={() => setInviteOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Add employee
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {activeStaff.map((member) => (
            <Card key={member.id} className="transition-colors hover:bg-accent/40">
              <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3 sm:flex-nowrap sm:gap-0 sm:p-4">
                <Link href={`/employees/${member.id}`} className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 cursor-pointer">
                  {/* Avatar */}
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm bg-accent text-brand-text font-bold text-sm">
                    {member.first_name[0]}{member.last_name[0]}
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-sm font-semibold text-foreground break-words">
                        {member.first_name} {member.last_name}
                      </p>
                      <Badge variant={roleColors[member.role.toLowerCase()] ?? "secondary"}>
                        {customRoles?.find((r) => r.name.toLowerCase() === member.role.toLowerCase())?.name
                          ?? roleLabels[member.role.toLowerCase()]
                          ?? member.role}
                      </Badge>
                      {member.pin_hash && (
                        <Lock className="h-3 w-3 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                      <span className="flex min-w-0 max-w-full items-center gap-1 text-xs text-muted-foreground">
                        <Mail className="h-3 w-3 shrink-0" /> <span className="truncate">{member.email}</span>
                      </span>
                      {member.phone && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Phone className="h-3 w-3" /> {member.phone}
                        </span>
                      )}
                      {member.profile_branches && member.profile_branches.length > 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {member.profile_branches.length === 1
                            ? member.profile_branches[0].branches?.name ?? "N/A"
                            : `${member.profile_branches.length} branches: ${member.profile_branches
                                .map((pb) => pb.branches?.name)
                                .filter(Boolean)
                                .join(", ")}`}
                        </span>
                      ) : (
                        member.branches?.name && (
                          <span className="text-xs text-muted-foreground">
                            {member.branches.name}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                </Link>

                {/* PIN editing inline */}
                {editingPin === member.id && (
                  <div className="order-last flex w-full items-center gap-2 sm:order-none sm:mr-3 sm:w-auto">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinValue}
                      onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ""))}
                      placeholder="0000"
                      className="w-20 h-8 text-center text-sm font-mono border rounded-md"
                      autoFocus
                    />
                    <Button size="sm" variant="outline" onClick={() => handleSavePin(member.id)} disabled={pinValue.length !== 4}>
                      Save
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setEditingPin(null); setPinValue(""); }}>
                      Cancel
                    </Button>
                  </div>
                )}

                {/* Actions dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 sm:h-8 sm:w-8" aria-label={`Actions for ${member.first_name} ${member.last_name}`}>
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    {/* Change role — locked for the Owner. */}
                    <div className="px-2 py-1.5">
                      <p className="text-xs text-muted-foreground mb-1">
                        {isOwnerRole(member.role) ? "Role (protected)" : "Change Role"}
                      </p>
                      {isOwnerRole(member.role) ? (
                        <div className="flex items-center gap-1.5 rounded-md border border-input bg-muted/40 px-2 py-1 text-xs">
                          <Lock className="h-3 w-3 text-muted-foreground" />
                          <span>Owner</span>
                        </div>
                      ) : (
                        <Select
                          value={member.role}
                          onValueChange={(v) =>
                            updateRole.mutate(
                              { id: member.id, role: v as UserRole },
                              {
                                onSuccess: () =>
                                  toast.success("Role updated", {
                                    description: `${member.first_name} ${member.last_name} is now ${
                                      roleLabels[v.toLowerCase()] ??
                                      customRoles?.find((r) => r.name.toLowerCase() === v)?.name ??
                                      v
                                    }`,
                                  }),
                                onError: (err) =>
                                  toast.error("Couldn't update the role", {
                                    description: err.message,
                                  }),
                              }
                            )
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">Administrator</SelectItem>
                            <SelectItem value="manager">Manager</SelectItem>
                            <SelectItem value="cashier">Cashier</SelectItem>
                            <SelectItem value="accountant">Accountant</SelectItem>
                            {customRoles
                              ?.filter((r) => !r.is_built_in && r.name.toLowerCase() !== "owner")
                              .map((r) => (
                                <SelectItem key={r.id} value={r.name.toLowerCase()}>
                                  {r.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                    <DropdownMenuSeparator />
                    {/* Set/Change PIN — start blank because the stored hash
                        is bcrypt and unrecoverable (migration 00013). */}
                    <DropdownMenuItem onClick={() => { setEditingPin(member.id); setPinValue(""); }}>
                      <KeyRound className="mr-2 h-4 w-4" />
                      {member.pin_hash ? "Change POS PIN" : "Set POS PIN"}
                    </DropdownMenuItem>
                    {member.pin_hash && (
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() =>
                          clearPin.mutate(member.id, {
                            onSuccess: () =>
                              toast.success("POS PIN cleared", {
                                description: `${member.first_name} ${member.last_name}`,
                              }),
                            onError: (err) =>
                              toast.error("Couldn't clear the POS PIN", {
                                description: err.message,
                              }),
                          })
                        }
                        disabled={clearPin.isPending}
                      >
                        <KeyRound className="mr-2 h-4 w-4" />
                        Clear POS PIN
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() =>
                        deactivate.mutate(member.id, {
                          onSuccess: () =>
                            toast.success("Employee deactivated", {
                              description: `${member.first_name} ${member.last_name}`,
                            }),
                          onError: (err) =>
                            toast.error("Couldn't deactivate the employee", {
                              description: err.message,
                            }),
                        })
                      }
                      disabled={isOwnerRole(member.role)}
                    >
                      <UserX className="mr-2 h-4 w-4" />
                      {isOwnerRole(member.role) ? "Deactivate (locked)" : "Deactivate"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Inactive Employees */}
      {showInactive && inactiveStaff.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground mt-4">Inactive Employees</h2>
          {inactiveStaff.map((member) => (
            <Card key={member.id} className="opacity-60 hover:opacity-100 transition-opacity">
              <CardContent className="flex items-center justify-between gap-2 p-3 sm:gap-0 sm:p-4">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground font-bold text-sm">
                    {member.first_name[0]}{member.last_name[0]}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-sm font-semibold text-muted-foreground">
                        {member.first_name} {member.last_name}
                      </p>
                      <Badge variant="secondary">
                        {roleLabels[member.role.toLowerCase()] ?? member.role}
                      </Badge>
                      <Badge variant="destructive">Inactive</Badge>
                    </div>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground mt-0.5">
                      <Mail className="h-3 w-3 shrink-0" /> <span className="truncate">{member.email}</span>
                    </span>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    reactivate.mutate(member.id, {
                      onSuccess: () =>
                        toast.success("Employee reactivated", {
                          description: `${member.first_name} ${member.last_name}`,
                        }),
                      onError: (err) =>
                        toast.error("Couldn't reactivate the employee", {
                          description: err.message,
                        }),
                    })
                  }
                  disabled={reactivate.isPending}
                >
                  {reactivate.isPending && reactivate.variables === member.id ? (
                    <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                  ) : null}
                  Reactivate
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <InviteEmployeeDialog open={inviteOpen} onOpenChange={setInviteOpen} />
    </div>
  );
}
