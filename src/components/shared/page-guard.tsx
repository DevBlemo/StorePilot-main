"use client";

import { PermissionGuard } from "@/components/shared/permission-guard";

/**
 * Pre-built page guards for common permissions.
 * Use these to wrap page content in server components.
 */

export function ProductsGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="bo_manage_items">{children}</PermissionGuard>;
}

export function InventoryGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="bo_manage_items">{children}</PermissionGuard>;
}

export function CustomersGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="manage_customers">{children}</PermissionGuard>;
}

export function OrdersGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="view_sales_reports">{children}</PermissionGuard>;
}

export function ReportsGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="view_sales_reports">{children}</PermissionGuard>;
}

export function EmployeesGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="manage_employees">{children}</PermissionGuard>;
}

export function SettingsGuard({ children }: { children: React.ReactNode }) {
  return <PermissionGuard permission="manage_features">{children}</PermissionGuard>;
}
