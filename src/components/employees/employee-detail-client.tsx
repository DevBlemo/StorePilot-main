"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, Pencil, Mail, Phone, Building2, Shield, Lock,
  ShoppingCart, TrendingUp, Package, Calendar,
  Loader2, UserX, UserCheck,
} from "lucide-react";
import { CediSign } from "@/components/ui/cedi-sign";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  useEmployeeProfile, useEmployeeStats, useEmployeeOrders,
} from "@/hooks/use-employee-detail";
import { useDeactivateStaff, useReactivateStaff } from "@/hooks/use-staff";
import { EditEmployeeDialog } from "@/components/employees/edit-employee-dialog";
import { RecentShifts } from "@/components/employees/recent-shifts";
import { PricePermissionRow } from "@/components/employees/price-permission-row";
import { ExpensePermissionRow } from "@/components/employees/expense-permission-row";
import { toast } from "@/lib/toast";

// Keys are lowercased — callers normalise member.role before lookup.
const roleLabels: Record<string, string> = {
  owner: "Owner",
  super_admin: "Owner",
  admin: "Administrator",
  administrator: "Administrator",
  manager: "Manager",
  cashier: "Cashier",
  accountant: "Accountant",
};

const roleColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  owner: "destructive",
  super_admin: "destructive",
  admin: "default",
  administrator: "default",
  manager: "warning",
  cashier: "success",
  accountant: "secondary",
};

const statusColors: Record<string, "default" | "success" | "warning" | "destructive" | "secondary"> = {
  completed: "success",
  draft: "secondary",
  confirmed: "warning",
  refunded: "destructive",
  voided: "destructive",
};

export function EmployeeDetailClient({ employeeId }: { employeeId: string }) {
  const { data: employee, isLoading } = useEmployeeProfile(employeeId);
  const { data: stats } = useEmployeeStats(employeeId);
  const { data: orders } = useEmployeeOrders(employeeId);
  const deactivate = useDeactivateStaff();
  const reactivate = useReactivateStaff();
  const [editOpen, setEditOpen] = useState(false);
  // `Date.now()` is impure at render time — read once at mount via the
  // small hook below so re-renders don't drift the value. Called before
  // any conditional return to satisfy rules-of-hooks.
  const daysSinceJoined = useDaysSince(employee?.created_at ?? null) ?? 0;

  if (isLoading) {
    return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (!employee) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/employees"><ArrowLeft className="mr-2 h-4 w-4" />Back</Link>
        </Button>
        <p className="text-center text-sm text-muted-foreground py-8">Employee not found</p>
      </div>
    );
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("en-GH", {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" asChild>
            <Link href="/employees" aria-label="Back to staff"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-sm bg-accent text-brand-text text-xl font-bold">
            {employee.first_name[0]}{employee.last_name[0]}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="break-words text-2xl font-bold text-foreground">
                {employee.first_name} {employee.last_name}
              </h1>
              <Badge variant={roleColors[employee.role.toLowerCase()] ?? "secondary"}>
                {roleLabels[employee.role.toLowerCase()] ?? employee.role}
              </Badge>
              {!employee.is_active && (
                <Badge variant="destructive">Inactive</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Joined {daysSinceJoined === 0 ? "today" : `${daysSinceJoined} days ago`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="mr-2 h-4 w-4" /> Edit
          </Button>
          {employee.is_active ? (
            <Button
              variant="destructive" size="sm"
              onClick={() =>
                deactivate.mutate(employee.id, {
                  onSuccess: () =>
                    toast.success("Employee deactivated", {
                      description: `${employee.first_name} ${employee.last_name}`,
                    }),
                  onError: (err) =>
                    toast.error("Couldn't deactivate the employee", {
                      description: err.message,
                    }),
                })
              }
              disabled={deactivate.isPending || employee.role.toLowerCase() === "owner"}
              title={
                employee.role.toLowerCase() === "owner"
                  ? "The Owner cannot be deactivated"
                  : undefined
              }
            >
              <UserX className="mr-2 h-4 w-4" /> Deactivate
            </Button>
          ) : (
            <Button
              variant="default" size="sm"
              onClick={() =>
                reactivate.mutate(employee.id, {
                  onSuccess: () =>
                    toast.success("Employee reactivated", {
                      description: `${employee.first_name} ${employee.last_name}`,
                    }),
                  onError: (err) =>
                    toast.error("Couldn't reactivate the employee", {
                      description: err.message,
                    }),
                })
              }
              disabled={reactivate.isPending}
            >
              <UserCheck className="mr-2 h-4 w-4" /> Reactivate
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left: Stats + Orders */}
        <div className="lg:col-span-2 space-y-6">
          {/* Performance Stats */}
          {stats && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-4">
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Total revenue</p>
                    <CediSign className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">GH₵ {stats.totalRevenue.toFixed(2)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Orders handled</p>
                    <ShoppingCart className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{stats.totalOrders}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Avg order value</p>
                    <TrendingUp className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">GH₵ {stats.avgOrderValue.toFixed(2)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="type-label min-w-0 text-muted-foreground">Items sold</p>
                    <Package className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
                  </div>
                  <p className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{stats.totalItemsSold}</p>
                </CardContent>
              </Card>
            </div>
          )}

          <RecentShifts cashierId={employeeId} />

          {/* Recent Transactions */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Transactions</CardTitle>
            </CardHeader>
            <CardContent>
              {!orders || orders.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">
                  No transactions yet
                </p>
              ) : (
                <div className="space-y-2">
                  {orders.map((order) => (
                    <Link key={order.id} href={`/orders/${order.id}`}>
                      <div className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/30 transition-colors">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="text-sm font-medium">
                              GH₵ {order.total_amount.toFixed(2)}
                            </p>
                            <Badge variant={statusColors[order.status] ?? "secondary"} className="text-[10px]">
                              {order.status}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 mt-0.5">
                            <Calendar className="h-3 w-3 shrink-0 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">
                              {formatDate(order.created_at)}
                            </span>
                            {order.customers?.name && (
                              <span className="text-xs text-muted-foreground">
                                &middot; {order.customers.name}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 text-[10px] font-mono text-muted-foreground">
                          #{order.id.slice(0, 8)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Profile Info */}
        <div className="space-y-6">
          {/* Contact */}
          <Card>
            <CardHeader><CardTitle className="text-base">Contact Information</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3 text-sm">
                <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="min-w-0 break-all sm:truncate">{employee.email}</span>
              </div>
              {employee.phone && (
                <div className="flex items-center gap-3 text-sm">
                  <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span>{employee.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-3 text-sm">
                <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="min-w-0 break-words">{employee.branches?.name ?? "No branch assigned"}</span>
              </div>
            </CardContent>
          </Card>

          {/* Access */}
          <Card>
            <CardHeader><CardTitle className="text-base">Access & Security</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Role</span>
                <Badge variant={roleColors[employee.role] ?? "secondary"}>
                  {roleLabels[employee.role] ?? employee.role}
                </Badge>
              </div>
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">POS PIN</span>
                <div className="flex items-center gap-1">
                  <Lock className="h-3 w-3 text-muted-foreground" />
                  <span>{employee.pin_hash ? "Set" : "Not set"}</span>
                </div>
              </div>
              <Separator />
              <PricePermissionRow
                employeeId={employee.id}
                employeeName={employee.first_name}
                role={employee.role}
                enabled={!!employee.can_apply_discounts}
              />
              <Separator />
              <ExpensePermissionRow
                employeeId={employee.id}
                employeeName={employee.first_name}
                role={employee.role}
                enabled={!!employee.can_manage_expenses}
              />
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Status</span>
                <Badge variant={employee.is_active ? "success" : "destructive"}>
                  {employee.is_active ? "Active" : "Inactive"}
                </Badge>
              </div>
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Account Created</span>
                <span className="text-xs">{formatDate(employee.created_at)}</span>
              </div>
              {stats?.lastOrderDate && (
                <>
                  <Separator />
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Last Transaction</span>
                    <span className="text-xs">{formatDate(stats.lastOrderDate)}</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <EditEmployeeDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        employee={employee}
      />
    </div>
  );
}

/** Days between `dateStr` and now, computed once at mount. */
function useDaysSince(dateStr: string | null): number | null {
  const [days] = useState<number | null>(() => {
    if (!dateStr) return null;
    return Math.floor(
      (Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24)
    );
  });
  return days;
}
