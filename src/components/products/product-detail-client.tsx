"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Pencil,
  Package,
  Percent,
  Ruler,
  Calendar,
  Loader2,
  Star,
  Clock,
  Boxes,
} from "lucide-react";
import { CediSign } from "@/components/ui/cedi-sign";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useProduct } from "@/hooks/use-products";
import { useProductUnits } from "@/hooks/use-product-units";
import { formatBaseUnitName, formatQty, pluralise } from "@/lib/units";
import { ProductFormDialog } from "@/components/products/product-form-dialog";
import { hasCritical, productIssues } from "@/lib/products/completeness";
import { useProductStock } from "@/hooks/use-product-activity";
import { ProductStockCard } from "@/components/products/product-stock-card";
import { ProductActivityCard } from "@/components/products/product-activity-card";

interface ProductDetailClientProps {
  productId: string;
}

export function ProductDetailClient({ productId }: ProductDetailClientProps) {
  const { data: product, isLoading, error } = useProduct(productId);
  const { data: productUnits } = useProductUnits(productId);
  const stock = useProductStock(productId);
  const [editOpen, setEditOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/products">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to products
          </Link>
        </Button>
        <EmptyState
          icon={<Package />}
          title={error ? "Couldn't load product" : "Product not found"}
          description={error ? `Error: ${error.message}` : undefined}
        />
      </div>
    );
  }

  function formatCurrency(amount: number) {
    return `GH₵ ${amount.toFixed(2)}`;
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("en-GH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const issues = productIssues(product);

  const margin =
    product.cost_price > 0
      ? (((product.base_price - product.cost_price) / product.base_price) * 100).toFixed(1)
      : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Back to products" asChild>
            <Link href="/products">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="min-w-0 break-words text-xl font-bold text-foreground sm:text-2xl">
                {product.name}
              </h1>
              {product.is_favorite && (
                <Star className="h-5 w-5 shrink-0 fill-primary text-primary" />
              )}
            </div>
            <p className="break-words text-sm text-muted-foreground">
              {product.categories?.name ?? "Uncategorized"}
            </p>
          </div>
        </div>
        <Button className="w-full sm:w-auto" onClick={() => setEditOpen(true)}>
          <Pencil className="mr-2 h-4 w-4" />
          Edit Product
        </Button>
      </div>

      {/* What this record is missing, and why it matters. */}
      {issues.length > 0 && product.is_active && (
        <div
          className={`flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-start sm:justify-between ${
            hasCritical(issues) ? "border-warning/30 bg-warning-subtle" : "border-border bg-card"
          }`}
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold">This product has incomplete details</p>
            <ul className="space-y-0.5 text-xs">
              {issues.map((i) => (
                <li key={i.key}>
                  <span className="font-medium">{i.label}.</span>{" "}
                  <span className="text-muted-foreground">{i.impact}</span>
                </li>
              ))}
            </ul>
          </div>
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setEditOpen(true)}>
            Fill in now
          </Button>
        </div>
      )}

      {/* Main content */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        {/* Left column — Pricing & Details */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6">
          {/* Pricing card */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pricing</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
                <PriceStat
                  label="Selling Price"
                  value={formatCurrency(product.base_price)}
                  icon={CediSign}
                  highlight
                />
                <PriceStat
                  label="Cost Price"
                  value={
                    product.cost_price > 0
                      ? formatCurrency(product.cost_price)
                      : "N/A"
                  }
                  icon={CediSign}
                />
                <PriceStat
                  label="Tax Rate"
                  value={`${(product.tax_rate * 100).toFixed(1)}%`}
                  icon={Percent}
                />
                <PriceStat
                  label="Margin"
                  value={margin ? `${margin}%` : "N/A"}
                  icon={Percent}
                />
              </div>
            </CardContent>
          </Card>

          {/* Description */}
          {product.description && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Description</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                  {product.description}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Identification */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Identification</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailRow
                  icon={Ruler}
                  label="Unit of Measure"
                  value={product.unit}
                />
                {/* Only rendered for products that actually have packs, so
                    the panel is unchanged for everything else. */}
                {(productUnits ?? []).length > 0 && (
                  <DetailRow
                    icon={Boxes}
                    label="Pack sizes"
                    value={(productUnits ?? [])
                      .filter((u) => u.is_active)
                      .map(
                        (u) =>
                          `1 ${u.name} = ${formatQty(Number(u.factor))} ${pluralise(
                            formatBaseUnitName(product.unit),
                            Number(u.factor)
                          ).toLowerCase()}`
                      )
                      .join(" · ")}
                  />
                )}
                <DetailRow
                  icon={Package}
                  label="Category"
                  value={product.categories?.name ?? "Uncategorized"}
                />
              </div>
            </CardContent>
          </Card>

          <ProductActivityCard
            productId={product.id}
            createdAt={product.created_at}
            currentQty={product.track_inventory ? stock.data?.quantity : 0}
            tracked={product.track_inventory}
          />
        </div>

        {/* Right column — Stock, Status & Metadata */}
        <div className="space-y-4 sm:space-y-6">
          <ProductStockCard
            product={product}
            units={productUnits}
            stock={stock.data}
            loading={stock.isLoading}
          />

          {/* Status */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Active</span>
                <Badge variant={product.is_active ? "success" : "destructive"}>
                  {product.is_active ? "Active" : "Inactive"}
                </Badge>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  Track Inventory
                </span>
                <Badge variant={product.track_inventory ? "success" : "secondary"}>
                  {product.track_inventory ? "Yes" : "No"}
                </Badge>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  Track Expiry
                </span>
                <Badge variant={product.track_expiry ? "warning" : "secondary"}>
                  {product.track_expiry ? "Yes" : "No"}
                </Badge>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Favourite</span>
                <Badge variant={product.is_favorite ? "default" : "secondary"}>
                  {product.is_favorite ? "Yes" : "No"}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Timestamps */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Timestamps</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <DetailRow
                icon={Calendar}
                label="Created"
                value={formatDate(product.created_at)}
              />
              <DetailRow
                icon={Clock}
                label="Last Updated"
                value={formatDate(product.updated_at)}
              />
            </CardContent>
          </Card>

        </div>
      </div>

      {/* Edit dialog */}
      <ProductFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        product={product}
      />
    </div>
  );
}

function PriceStat({
  label,
  value,
  icon: Icon,
  highlight,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  highlight?: boolean;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <p
        className={`break-words text-lg font-semibold ${highlight ? "text-primary" : "text-foreground"}`}
      >
        {value}
      </p>
    </div>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-words text-sm font-medium text-foreground">{value}</p>
      </div>
    </div>
  );
}
