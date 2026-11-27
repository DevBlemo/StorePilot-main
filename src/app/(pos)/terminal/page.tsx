"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  Search,
  ArrowLeft,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Pencil,
  Loader2,
  Package,
  User,
  UserCog,
  ChevronDown,
  Repeat,
  LogOut,
  ClipboardCheck,
  ArrowDownCircle,
  Receipt,
  Wallet,
  Banknote,
  TrendingUp,
  PackageX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils/cn";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProducts, type ProductWithCategory } from "@/hooks/use-products";
import { useTerminalContinuity } from "@/hooks/use-terminal-continuity";
import { clearAllTerminalState } from "@/lib/pos/terminal-persistence";
import { ProductTile } from "@/components/products/product-tile";
import { useCategories } from "@/hooks/use-categories";
import { useBranchProductUnits } from "@/hooks/use-product-units";
import {
  buildSaleUnits,
  defaultSaleUnit,
  sellableUnits,
  formatBaseUnitName,
  formatQty,
  pluralise,
  type SaleUnit,
} from "@/lib/units";
import { UnitPickerDialog } from "@/components/pos/unit-picker-dialog";
import { useRoles } from "@/hooks/use-roles";
import { hasBackOfficeAccess } from "@/lib/auth/permissions";
import { useExpenseAccess } from "@/hooks/use-expense-access";
import { chargedUnitPrice, useCartStore, type CartItem } from "@/stores/cart-store";
import { useAuthStore } from "@/stores/auth-store";
import { usePosSessionStore } from "@/stores/pos-session-store";
import { PaymentDialog } from "@/components/pos/payment-dialog";
import { BrandMark } from "@/components/brand/logo";
import { CustomerSearchDialog } from "@/components/pos/customer-search";
import { RedeemPointsDialog } from "@/components/pos/redeem-points-dialog";
import { LOYALTY_ENABLED } from "@/lib/loyalty/status";
import { CashierPinpad } from "@/components/pos/cashier-pinpad";
import { OpenShiftDialog } from "@/components/pos/open-shift-dialog";
import { CashMovementDialog } from "@/components/pos/cash-movement-dialog";
import { CloseShiftDialog } from "@/components/pos/close-shift-dialog";
import { PriceEditSheet } from "@/components/pos/price-edit-sheet";
import { usePricePermission } from "@/hooks/use-price-permission";
import type { CheckoutItem, CheckoutPayment } from "@/lib/checkout/actions";
import type { ReceiptPayload } from "@/lib/receipts/share";
import { submitCheckout } from "@/lib/offline/checkout-bridge";
import { toast } from "@/lib/toast";
import { restockList, shortfallNote, stockLevels } from "@/lib/inventory/restock";
import { signOutAction } from "@/lib/auth/actions";
import { closeShiftAction } from "@/lib/shifts/actions";
import { clearActiveCashierAction } from "@/lib/pos/actions";
import { useOpenShift } from "@/hooks/use-cash-management";
import { useInventory, inventoryKeys } from "@/hooks/use-inventory";
import { OfflineStatusBadge } from "@/components/pos/offline-status-badge";
import { ThemeMenuSub } from "@/components/ui/theme-switcher";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CashierSalesPanel } from "@/components/pos/cashier-sales-panel";
import { useCashierSales } from "@/hooks/use-cashier-sales";

export default function TerminalPage() {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const [openShiftDialogOpen, setOpenShiftDialogOpen] = useState(false);
  const [cashMovementOpen, setCashMovementOpen] = useState(false);
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [redeemPointsOpen, setRedeemPointsOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [salesPanelOpen, setSalesPanelOpen] = useState(false);

  const user = useAuthStore((s) => s.user);
  const branch = useAuthStore((s) => s.currentBranch);
  const activeCashier = usePosSessionStore((s) => s.activeCashier);
  const clearActiveCashier = usePosSessionStore((s) => s.clearActiveCashier);
  // Survives app switches, reloads and closed tabs: resumes the cashier and
  // their cart, locks after inactivity, guards against double charges.
  const continuity = useTerminalContinuity();

  const { data: categories } = useCategories();
  // The box updates on every keystroke; the grid follows a deferred copy, so
  // re-ranking and re-rendering hundreds of tiles never delays the next
  // character on a slow phone. Search covers the WHOLE catalogue — a
  // category chip left selected shouldn't hide the item being typed.
  const deferredSearch = useDeferredValue(search);
  const searching = deferredSearch.trim().length > 0;
  const { data: products, isLoading } = useProducts({
    search: deferredSearch || undefined,
    category_id: searching ? undefined : selectedCategory ?? undefined,
  });
  // Pack sizes for the whole branch catalogue in one query. Empty for shops
  // that don't use them, which is the common case — so the till behaves
  // exactly as before unless a product has actually been configured.
  const { data: productUnits } = useBranchProductUnits();
  // Stock on hand, purely to annotate the pack picker ("2 boxes available").
  // Best-effort: offline or on error it's simply absent and the picker still
  // works, because the server is the one that enforces stock anyway.
  const { data: branchInventory } = useInventory();
  const queryClient = useQueryClient();
  // Recorded stock per product, for the tile badges and cart warnings. The
  // till only ever warns on it; it never refuses a sale.
  const stockByProduct = useMemo(() => stockLevels(branchInventory), [branchInventory]);
  const outOfStockCount = useMemo(
    () => restockList(branchInventory).filter((r) => r.status === "out_of_stock").length,
    [branchInventory]
  );
  const { data: customRoles } = useRoles();
  const { data: openShift } = useOpenShift(activeCashier?.user_id);
  // Today's takings for the top-bar chip. Cheap (one aggregate) and the
  // single number a cashier glances at most, so it earns permanent space
  // where the full panel does not.
  const { data: todaySales, isError: todaySalesFailed } = useCashierSales(
    activeCashier?.user_id,
    "today"
  );

  // Prompt for an opening cash float the first time a freshly-PIN'd cashier
  // doesn't have an active shift yet. The dialog can be skipped — that just
  // implies opening_cash = 0 (no float). Tracked via a ref so the prompt
  // doesn't reopen on every render.
  const promptedFloatFor = useRef<string | null>(null);
  useEffect(() => {
    if (!activeCashier || openShift !== null) return;
    if (promptedFloatFor.current === activeCashier.user_id) return;
    promptedFloatFor.current = activeCashier.user_id;
    setOpenShiftDialogOpen(true);
  }, [activeCashier, openShift]);

  // Hydrate the offline products/customers cache once a cashier is signed
  // in. Best-effort — runs in the background and silently no-ops offline.
  // Products are branch-scoped so we preload only the catalog for the till
  // the cashier is operating on.
  const orgId = useAuthStore((s) => s.organisation?.id);
  const orgName = useAuthStore((s) => s.organisation?.name);
  const orgSettings = useAuthStore((s) => s.organisation?.settings);
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  useEffect(() => {
    if (!activeCashier || !orgId || !branchId) return;
    void import("@/lib/offline/preload").then((m) =>
      m.preloadOfflineCache(orgId, branchId)
    );
  }, [activeCashier, orgId, branchId]);

  // The back arrow exits the till to the back office. Only show it when
  // the active cashier's role actually has back-office access — otherwise
  // a cashier could land on the owner's dashboard via the device session.
  const cashierCanExitToBackOffice = activeCashier
    ? hasBackOfficeAccess(activeCashier.role, customRoles ?? null)
    : false;
  // Expenses: the owner's per-employee grant or the role. The pages check again.
  const canUseExpenses = useExpenseAccess(activeCashier?.user_id, activeCashier?.role);
  // Negotiated prices: per-employee grant or role grant. Checkout enforces it.
  const pricePermission = usePricePermission(
    activeCashier?.user_id,
    activeCashier?.role
  );
  const [priceEditItemId, setPriceEditItemId] = useState<string | null>(null);

  const cart = useCartStore();

  /** Product awaiting a "box or packet?" answer. null when nothing is asked. */
  const [unitPrompt, setUnitPrompt] = useState<{
    product: ProductWithCategory;
    units: SaleUnit[];
  } | null>(null);

  function baseOnHand(productId: string): number | null {
    if (!branchInventory) return null;
    const row = branchInventory.find(
      (i) => i.product_id === productId && i.variant_id == null
    );
    return row ? Number(row.quantity) : null;
  }

  /** This product's total in the cart, in base units, across pack sizes. */
  function inCartBase(productId: string): number {
    return useCartStore
      .getState()
      .items.filter((i) => i.product_id === productId)
      .reduce((sum, i) => sum + i.quantity * (i.unit_factor ?? 1), 0);
  }

  function addUnitToCart(product: ProductWithCategory, unit: SaleUnit) {
    // A product imported without a price would otherwise ring up as free.
    if (!(Number(unit.price) > 0)) {
      toast.error(`"${product.name}" has no price yet`, {
        description: "Set its selling price in Products before selling it.",
      });
      return;
    }
    // Selling past recorded stock is allowed: the cashier has the item in
    // hand, so the record is what's wrong. Say so once, as the cart crosses
    // the recorded amount, rather than on every tap.
    const level = stockByProduct.get(product.id);
    const before = inCartBase(product.id);
    if (level && !shortfallNote(level, before) && shortfallNote(level, before + unit.factor)) {
      toast.warning(
        level.onHand <= 0
          ? `"${product.name}" is out of stock`
          : `Only ${level.onHand} of "${product.name}" in stock`,
        {
          description:
            "You can still sell it. It's on the restock list, and the stock count will be corrected.",
        }
      );
    }
    cart.addItem({
      product_id: product.id,
      variant_id: undefined,
      name: product.name,
      quantity: 1,
      unit_price: unit.price,
      discount_amount: 0,
      tax_rate: product.tax_rate,
      unit_code: unit.code,
      unit_name: unit.name,
      unit_factor: unit.factor,
      base_unit_name: formatBaseUnitName(product.unit),
      // For the "not below cost" floor on a negotiated price. Per SOLD unit.
      cost_unit_price:
        Number(product.cost_price) > 0
          ? Number(product.cost_price) * unit.factor
          : null,
    });
  }

  function handleAddToCart(product: ProductWithCategory) {
    const configured = productUnits?.get(product.id);
    const options = sellableUnits(buildSaleUnits(product, configured));

    // One way to sell it → straight into the cart on a single tap, which is
    // every product in a shop that never configures pack sizes. The picker is
    // an extra step and must never appear for them.
    if (options.length <= 1) {
      addUnitToCart(product, options[0]);
      return;
    }

    // Lead with whatever the shop marked as its usual way of selling this,
    // so the most common choice is under the thumb first.
    const preferred = defaultSaleUnit(product, configured);
    const ordered = [
      ...options.filter((u) => u.code === preferred.code),
      ...options.filter((u) => u.code !== preferred.code),
    ];

    setUnitPrompt({ product, units: ordered });
  }

  async function handlePaymentConfirm(
    payments: CheckoutPayment[],
    { owing }: { owing: number }
  ) {
    if (!user || !branch) throw new Error("Missing user or branch");
    if (!activeCashier) throw new Error("No active cashier. Enter PIN first");

    const checkoutItems: CheckoutItem[] = cart.items.map((item) => ({
      product_id: item.product_id,
      variant_id: item.variant_id ?? null,
      product_name: item.name,
      quantity: item.quantity,
      // A raised price travels as the line's price; a lowered one as a
      // discount off the catalogue price.
      unit_price: chargedUnitPrice(item),
      discount_amount: item.discount_amount,
      tax_amount: item.tax_amount,
      total_amount: item.total,
      // The server works out and stamps the full adjustment record; the
      // reason is the only part the till supplies.
      ...(item.agreed_unit_price !== null && item.agreed_unit_price !== undefined
        ? { metadata: { price_adjustment: { reason: item.price_reason ?? null } } }
        : {}),
      // Only the code travels. processCheckout looks the factor up again
      // from the catalogue rather than believing anything the till says.
      unit_code: item.unit_code ?? null,
    }));

    // Marks the sale as in flight until the server answers: if the page is
    // reloaded meanwhile, the restored till checks whether it went through
    // instead of letting the same cart be charged twice.
    continuity.beginCheckout();
    const result = await submitCheckout({
      branch_id: branch.id,
      // Attribute the order to whoever is signed in at the till via PIN,
      // not the device-owner who unlocked the tablet that morning.
      cashier_id: activeCashier.user_id,
      customer_id: cart.customer_id,
      currency: "GHS",
      offline_id: cart.offline_id,
      notes: cart.notes || undefined,
      items: checkoutItems,
      payments,
      subtotal: cart.subtotal,
      discount_amount: cart.totalDiscount,
      tax_amount: cart.totalTax,
      total_amount: cart.grandTotal,
      loyalty_points_redeemed: cart.loyalty_points_redeemed || undefined,
      // Part paid: the rest stays on the sale as a balance owing.
      ...(owing > 0 ? { allow_balance: true } : {}),
    }).finally(() => continuity.endCheckout());

    if (!result.ok) {
      throw new Error(result.error);
    }
    // Stock just moved: refresh the tile badges and the out-of-stock count.
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.all });

    // Snapshot the receipt BEFORE clearing — the cart is the only place the
    // line items exist on the offline path, and a moment from now it is empty.
    const orderId = "order_id" in result ? result.order_id : null;
    const receipt: ReceiptPayload = {
      orderId,
      // An offline sale has no server id yet; the offline_id's first bytes are
      // what the queued order will be numbered by, so the reference the
      // customer is handed matches the one that eventually lands.
      ref: `#${(orderId ?? cart.offline_id).slice(0, 8).toUpperCase()}`,
      businessName: orgName ?? "StorePilot",
      branchName: branch.name,
      cashierName:
        `${activeCashier.first_name} ${activeCashier.last_name}`.trim() || null,
      customerName: cart.customer_name,
      occurredAt: new Date(),
      currency: "GHS",
      lines: cart.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitName: item.unit_name ?? null,
        // What the customer agreed to pay per unit, so the line reads true.
        unitPrice: item.agreed_unit_price ?? item.unit_price,
        total: item.total,
      })),
      subtotal: cart.subtotal,
      discount: cart.totalDiscount,
      tax: cart.totalTax,
      total: cart.grandTotal,
      payments: payments.map((p) => ({
        method: p.method,
        amount: p.amount,
        tendered:
          typeof p.provider_data?.tendered === "number"
            ? p.provider_data.tendered
            : null,
        change:
          typeof p.provider_data?.change_due === "number"
            ? p.provider_data.change_due
            : null,
      })),
      balanceDue: owing > 0 ? owing : null,
      header: orgSettings?.receipt_header ?? null,
      footer: orgSettings?.receipt_footer ?? null,
    };

    // Clear the cart after successful checkout (online path or offline-queued)
    cart.clearCart();

    return receipt;
  }

  // Gate the terminal behind PIN entry. Cashier swaps don't end the
  // device session; they just reset the active cashier in the POS store.
  if (!activeCashier) {
    // Checking for a session to resume — a spinner, not a PIN pad that
    // would flash and vanish for a cashier who is about to be let back in.
    if (continuity.restoring) {
      return (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      );
    }
    return <CashierPinpad />;
  }

  /**
   * The cart markup, rendered in the sidebar on desktop and inside a bottom
   * sheet on mobile.
   *
   * A render helper rather than a component: a component declared in the
   * render body is a fresh type on every keystroke, so React tears down and
   * remounts the whole subtree — losing focus in the quantity fields. Calling
   * a function inlines the JSX into the parent tree, which is what we want.
   */
  const renderCart = ({
    onCharge,
    inSheet,
  }: { onCharge?: () => void; inSheet?: boolean } = {}) => {
    return (
      <>
          {/* Cart Header. shrink-0 here and on the two bands below: in the
              mobile sheet these are flex children of a fixed-height column,
              and without it the browser crushes them instead of scrolling
              the item list. inSheet clears the sheet's own close button,
              which would otherwise land on top of Clear. */}
            <div
              className={cn(
                "flex shrink-0 items-center justify-between border-b border-border p-4",
                inSheet && "pr-12"
              )}
            >
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5 text-foreground" />
                <h3 className="font-semibold text-foreground">Cart</h3>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{cart.itemCount} items</Badge>
                {cart.items.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs text-destructive"
                    onClick={() => cart.clearCart()}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
  
            {/* Customer Selection */}
            <div className="shrink-0 border-b border-border px-4 py-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCustomerSearchOpen(true)}
                  className="flex items-center gap-2 flex-1 rounded-lg px-3 py-2 text-sm hover:bg-accent transition-colors"
                >
                  <User className="h-4 w-4 text-muted-foreground" />
                  {cart.customer_name ? (
                    <div className="flex flex-col items-start min-w-0">
                      <span className="font-medium text-foreground truncate w-full">
                        {cart.customer_name}
                      </span>
                      {LOYALTY_ENABLED && (
                        <span className="text-[10px] text-muted-foreground">
                          {cart.customer_loyalty_points.toLocaleString()} pts
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">
                      Add customer (optional)
                    </span>
                  )}
                </button>
                {LOYALTY_ENABLED && cart.customer_id && cart.customer_loyalty_points > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 shrink-0"
                    onClick={() => setRedeemPointsOpen(true)}
                    disabled={cart.items.length === 0}
                  >
                    Redeem
                  </Button>
                )}
              </div>
              {cart.loyalty_points_redeemed > 0 && (
                <p className="text-[10px] text-success px-3 mt-1">
                  {cart.loyalty_points_redeemed} pts applied as discount
                </p>
              )}
            </div>
  
            {/* Cart Items */}
            <div className="min-h-0 flex-1 overflow-auto p-4 scrollbar-thin">
              {cart.items.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <p className="text-sm text-muted-foreground text-center">
                    Search or tap products
                    <br />
                    to add to cart
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.items.map((item) => (
                    <CartItemRow
                      key={item.id}
                      item={item}
                      onIncrement={() =>
                        cart.updateItemQuantity(item.id, item.quantity + 1)
                      }
                      onDecrement={() =>
                        cart.updateItemQuantity(item.id, item.quantity - 1)
                      }
                      onRemove={() => cart.removeItem(item.id)}
                      stockNote={shortfallNote(
                        stockByProduct.get(item.product_id),
                        cart.items
                          .filter((i) => i.product_id === item.product_id)
                          .reduce((sum, i) => sum + i.quantity * (i.unit_factor ?? 1), 0)
                      )}
                      onEditPrice={
                        pricePermission.canAdjust
                          ? () => setPriceEditItemId(item.id)
                          : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </div>
  
            {/* Cart Summary */}
            <div className="shrink-0 space-y-2 border-t border-border p-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span>GH₵ {cart.subtotal.toFixed(2)}</span>
              </div>
              {cart.totalDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Discount</span>
                  <span className="text-destructive">
                    -GH₵ {cart.totalDiscount.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Tax</span>
                <span>GH₵ {cart.totalTax.toFixed(2)}</span>
              </div>
              <Separator />
              <div className="flex justify-between text-lg font-bold">
                <span>Total</span>
                <span>GH₵ {cart.grandTotal.toFixed(2)}</span>
              </div>
  
              <Button
                className="w-full h-12 text-base"
                disabled={cart.items.length === 0}
                onClick={() => {
                  onCharge?.();
                  setPaymentOpen(true);
                }}
              >
                Charge GH₵ {cart.grandTotal.toFixed(2)}
              </Button>
            </div>
      </>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* POS Top Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {cashierCanExitToBackOffice && (
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" asChild>
              <Link href="/overview">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            </Button>
          )}
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark size={28} />
            <span className="hidden truncate text-sm font-semibold sm:inline">
              POS Terminal
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Today at a glance. Tapping opens the full breakdown — the chip
              answers "how am I doing" without costing a tap or a panel. */}
          <button
            type="button"
            onClick={() => setSalesPanelOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-left transition-colors hover:border-primary/50 hover:bg-accent"
            aria-label="View my sales"
          >
            <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" />
            {todaySalesFailed ? (
              <span className="text-xs font-medium text-muted-foreground">
                My sales
              </span>
            ) : (
              <>
                <span className="text-xs font-semibold tabular-nums">
                  GH₵ {Number(todaySales?.total_sales ?? 0).toFixed(2)}
                </span>
                <span className="hidden text-[10px] text-muted-foreground sm:inline">
                  today · {todaySales?.order_count ?? 0}
                </span>
              </>
            )}
          </button>
          {/* Out-of-stock count, only when there is something to restock. */}
          {outOfStockCount > 0 && (
            <Link
              href="/terminal/restock"
              className="flex h-8 shrink-0 items-center gap-1 rounded-md bg-danger-subtle px-2 text-xs font-semibold text-destructive transition-opacity hover:opacity-80"
              aria-label={`${outOfStockCount} products out of stock. Open the restock list`}
            >
              <PackageX className="h-3.5 w-3.5" />
              <span className="tabular-nums">{outOfStockCount}</span>
              <span className="hidden sm:inline">out of stock</span>
            </Link>
          )}
          {/* Visible on phones too: a cashier needs to know a sale is only
              saved locally, whatever the screen size. */}
          <OfflineStatusBadge />
          <span className="text-xs text-muted-foreground hidden md:inline">
            {branch?.name ?? "Main branch"}
          </span>
          {/* Active cashier — tap to open the till menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="ml-1 gap-1.5 h-8">
                <UserCog className="h-3.5 w-3.5" />
                <span className="hidden sm:inline text-xs">
                  {activeCashier.first_name} {activeCashier.last_name}
                </span>
                <span className="sm:hidden text-xs">
                  {activeCashier.first_name[0]}
                  {activeCashier.last_name[0]}
                </span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-0.5">
                  <p className="text-sm font-semibold leading-none">
                    {activeCashier.first_name} {activeCashier.last_name}
                  </p>
                  <p className="text-xs text-muted-foreground capitalize">
                    {activeCashier.role}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSalesPanelOpen(true)}>
                <TrendingUp className="mr-2 h-4 w-4" />
                My sales
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/terminal/transactions">
                  <Receipt className="mr-2 h-4 w-4" />
                  Recent transactions
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/terminal/restock">
                  <PackageX className="mr-2 h-4 w-4" />
                  Restock list
                </Link>
              </DropdownMenuItem>
              {canUseExpenses && (
                <DropdownMenuItem asChild>
                  <Link href="/expenses">
                    <Banknote className="mr-2 h-4 w-4" />
                    Expenses
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => setCashMovementOpen(true)}
                disabled={!openShift}
              >
                <Wallet className="mr-2 h-4 w-4" />
                Cash movement
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setCloseShiftOpen(true)}
                disabled={!openShift}
              >
                <ClipboardCheck className="mr-2 h-4 w-4" />
                Close shift
              </DropdownMenuItem>
              {!openShift && (
                <DropdownMenuItem onSelect={() => setOpenShiftDialogOpen(true)}>
                  <ArrowDownCircle className="mr-2 h-4 w-4" />
                  Start shift
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  // Close the outgoing cashier's shift AND clear the
                  // server-side active-cashier row before swapping.
                  // Without the DB clear, dashboard guards would still
                  // see the old cashier's role on subsequent requests.
                  const id = activeCashier.user_id;
                  // Their cart is already saved under their name; the next
                  // cashier starts from their own.
                  continuity.releaseCashier();
                  clearActiveCashier();
                  void clearActiveCashierAction();
                  void closeShiftAction(id);
                }}
              >
                <Repeat className="mr-2 h-4 w-4" />
                Switch cashier
              </DropdownMenuItem>
              <ThemeMenuSub />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  // Hard sign-out — ends the device session entirely. The
                  // owner will need to sign back in with email + password.
                  // Nothing of the till's state outlives the sign-out.
                  clearAllTerminalState();
                  void signOutAction();
                }}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign out of device
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Main POS Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Panel: Product Search + Grid. min-w-0/min-h-0 let it shrink
            so the grid scrolls inside it rather than pushing the page. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background p-3 sm:p-4 md:border-r md:border-border">
          {/* Search Bar */}
          <div className="relative mb-3 shrink-0 sm:mb-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search products..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              enterKeyHint="search"
              autoComplete="off"
              className="h-11 pl-10 text-base sm:h-12"
            />
          </div>

          {/* Category Tabs */}
          <div className="-mx-3 mb-3 flex shrink-0 gap-2 overflow-x-auto px-3 pb-1 scrollbar-thin sm:mx-0 sm:mb-4 sm:px-0">
            <Button
              variant={selectedCategory === null ? "default" : "outline"}
              size="sm"
              className="shrink-0"
              onClick={() => setSelectedCategory(null)}
            >
              All
            </Button>
            {categories?.map((cat) => (
              <Button
                key={cat.id}
                variant={selectedCategory === cat.id ? "default" : "outline"}
                size="sm"
                className="shrink-0"
                onClick={() =>
                  setSelectedCategory(
                    selectedCategory === cat.id ? null : cat.id
                  )
                }
              >
                {cat.name}
              </Button>
            ))}
          </div>

          {/* Product Grid */}
          <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
            {isLoading ? (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : !products || products.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                <Package className="h-10 w-10 text-muted-foreground/40 mb-2" />
                <p className="text-sm text-muted-foreground">
                  {search ? "No products found" : "No products in catalogue"}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
                {products.map((product) => (
                  <ProductTile
                    key={product.id}
                    product={product}
                    stock={stockByProduct.get(product.id)}
                    onSelect={() => handleAddToCart(product)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/*
          Cart. A fixed side panel from md up; below that the screen is too
          narrow to carry both a usable product grid and a 320px column, so
          the same markup moves into a bottom sheet reached from the bar
          pinned above. One renderCart(), two placements — the alternative is
          two copies of the checkout UI drifting apart.
        */}
        <div className="hidden w-80 shrink-0 flex-col bg-background md:flex lg:w-96">
          {renderCart()}
        </div>
      </div>

      {/* Mobile: standing cart bar. Always shows the running total, so the
          cashier never has to open anything to know where the sale is. */}
      <div className="flex shrink-0 items-center gap-3 border-t border-border bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <div className="relative">
            <ShoppingCart className="h-5 w-5 text-foreground" />
            {cart.itemCount > 0 && (
              <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {cart.itemCount}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">
              {cart.items.length === 0
                ? "Cart is empty"
                : `${cart.itemCount} item${cart.itemCount === 1 ? "" : "s"}`}
            </p>
            <p className="text-sm font-bold">
              GH₵ {cart.grandTotal.toFixed(2)}
            </p>
          </div>
        </button>
        <Button
          className="h-11 shrink-0"
          disabled={cart.items.length === 0}
          onClick={() => setPaymentOpen(true)}
        >
          Charge
        </Button>
      </div>

      <Sheet open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <SheetContent
          side="bottom"
          className="flex h-[85dvh] flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Cart</SheetTitle>
          </SheetHeader>
          {renderCart({ onCharge: () => setMobileCartOpen(false), inSheet: true })}
        </SheetContent>
      </Sheet>

      {/* Negotiated price for one cart line. */}
      <PriceEditSheet
        open={priceEditItemId !== null && pricePermission.canAdjust}
        onOpenChange={(o) => {
          if (!o) setPriceEditItemId(null);
        }}
        item={cart.items.find((i) => i.id === priceEditItemId) ?? null}
        canSellBelowCost={pricePermission.belowCost}
        saleItems={cart.items}
        saleTotal={cart.grandTotal}
        onApply={(agreed, reason) => {
          if (!priceEditItemId) return;
          cart.setItemAgreedPrice(priceEditItemId, agreed, reason);
          toast.success(agreed === null ? "Price restored" : "Price updated");
        }}
        onApplySale={(total, reason) => {
          cart.setSaleAgreedTotal(total, reason);
          toast.success(total === null ? "Prices restored" : "Sale price updated");
        }}
      />

      {/* The cashier's own figures. */}
      <CashierSalesPanel
        open={salesPanelOpen}
        onOpenChange={setSalesPanelOpen}
        cashierId={activeCashier.user_id}
        cashierName={`${activeCashier.first_name} ${activeCashier.last_name}`}
        branchName={branch?.name ?? "Main branch"}
      />

      {/* Box or packet? Only mounts for products with pack sizes. */}
      {unitPrompt && (
        <UnitPickerDialog
          open={!!unitPrompt}
          onOpenChange={(o) => {
            if (!o) setUnitPrompt(null);
          }}
          productName={unitPrompt.product.name}
          units={unitPrompt.units}
          availableBase={baseOnHand(unitPrompt.product.id)}
          onPick={(unit) => {
            addUnitToCart(unitPrompt.product, unit);
            setUnitPrompt(null);
          }}
        />
      )}

      {/* Payment Dialog */}
      <PaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        totalAmount={cart.grandTotal}
        currency="GH₵"
        enabledMethods={orgSettings?.payment_methods_enabled ?? ["cash"]}
        customerName={cart.customer_name ?? null}
        requireCustomerForCredit={orgSettings?.require_customer_for_credit ?? true}
        onConfirm={handlePaymentConfirm}
        balance={cart.customer_id ? "allowed" : "needs_customer"}
      />

      {/* Customer Search Dialog */}
      <CustomerSearchDialog
        open={customerSearchOpen}
        onOpenChange={setCustomerSearchOpen}
      />

      {/* Shift management */}
      <OpenShiftDialog
        open={openShiftDialogOpen}
        onOpenChange={setOpenShiftDialogOpen}
        cashierId={activeCashier.user_id}
        branchId={branch?.id ?? null}
      />
      {openShift && (
        <>
          <CashMovementDialog
            open={cashMovementOpen}
            onOpenChange={setCashMovementOpen}
            shiftId={openShift.id}
          />
          <CloseShiftDialog
            open={closeShiftOpen}
            onOpenChange={setCloseShiftOpen}
            shiftId={openShift.id}
            onClosed={() => setCloseShiftOpen(false)}
          />
        </>
      )}


      {/* Loyalty redemption */}
      {LOYALTY_ENABLED && cart.customer_id && cart.customer_name && (
        <RedeemPointsDialog
          open={redeemPointsOpen}
          onOpenChange={setRedeemPointsOpen}
          customerId={cart.customer_id}
          customerName={cart.customer_name}
          availablePoints={cart.customer_loyalty_points}
          onRedeemed={(discount, points) =>
            cart.applyLoyaltyRedemption(discount, points)
          }
        />
      )}
    </div>
  );
}

function CartItemRow({
  item,
  onIncrement,
  onDecrement,
  onRemove,
  onEditPrice,
  stockNote,
}: {
  item: CartItem;
  onIncrement: () => void;
  onDecrement: () => void;
  onRemove: () => void;
  /** Absent when the person serving may not change prices. */
  onEditPrice?: () => void;
  /** Set when the cart holds more than recorded stock. A warning only. */
  stockNote?: string | null;
}) {
  const adjusted =
    item.agreed_unit_price !== null && item.agreed_unit_price !== undefined;
  // Negative when the price was lowered, positive when raised.
  const percentChange =
    adjusted && item.unit_price > 0
      ? Math.round(
          (((item.agreed_unit_price as number) - item.unit_price) /
            item.unit_price) *
            100
        )
      : 0;
  const priceText = (
    <>
      {adjusted && (
        <span className="mr-1 text-muted-foreground/70 line-through">
          GH₵ {item.unit_price.toFixed(2)}
        </span>
      )}
      <span className={adjusted ? "font-medium text-brand-text" : undefined}>
        GH₵ {(item.agreed_unit_price ?? item.unit_price).toFixed(2)}
      </span>
      {" x "}
      {item.quantity}
    </>
  );

  // Two rows so nothing has to share a line with the controls: on a phone
  // the old single row squeezed the name down to a few characters. Touch
  // targets are 36px, not 28px — this is tapped all day.
  //
  // When the cashier may change prices, the WHOLE card opens the price
  // sheet — a target nobody can miss — and says so in words. The quantity
  // and Remove buttons stop their clicks so they keep doing only their job.
  const stop =
    (fn: () => void) => (e: React.MouseEvent) => {
      e.stopPropagation();
      fn();
    };
  return (
    <div
      {...(onEditPrice
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": `Adjust price of ${item.name}`,
            onClick: onEditPrice,
            onKeyDown: (e: React.KeyboardEvent) => {
              // Only the card itself — not Enter on a button inside it.
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onEditPrice();
              }
            },
          }
        : {})}
      className={cn(
        "rounded-lg border border-border p-3",
        onEditPrice &&
          "cursor-pointer transition-[border-color,background-color,transform] hover:border-primary/50 hover:bg-accent/50 active:scale-[0.99]",
        adjusted && "border-primary/40 bg-accent/50"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium leading-snug text-foreground">
            {item.name}
            {item.unit_name && (
              <span className="ml-1.5 inline-block rounded bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium text-muted-foreground">
                {item.unit_name}
              </span>
            )}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span>{priceText}</span>
            {adjusted && percentChange !== 0 && (
              <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                {percentChange > 0 ? "+" : "−"}
                {Math.abs(percentChange)}%
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {/* What this line will actually take off the shelf. Without it a
                cashier ringing up 2 boxes has no way to see it's 8 packets. */}
            {item.unit_factor && item.unit_factor > 1 && (
              <>
                {item.quantity} {item.unit_name ?? ""}{" = "}
                {formatQty(item.quantity * item.unit_factor)}{" "}
                {pluralise(
                  item.base_unit_name ?? "unit",
                  item.quantity * item.unit_factor
                ).toLowerCase()}
              </>
            )}
          </p>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums">
          GH₵ {item.total.toFixed(2)}
        </p>
      </div>

      {stockNote && (
        <p className="mt-2 flex items-start gap-1.5 rounded-md bg-warning-subtle px-2 py-1.5 text-xs font-medium text-warning">
          <PackageX className="mt-px h-3.5 w-3.5 shrink-0" />
          {stockNote}
        </p>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={stop(onDecrement)}
            aria-label={`Decrease ${item.name}`}
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <span className="w-10 text-center text-sm font-medium tabular-nums">
            {item.quantity}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={stop(onIncrement)}
            aria-label={`Increase ${item.name}`}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          {/* Says, in words, that the card is the way in to the price. */}
          {onEditPrice && (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-semibold text-brand-text">
              <Pencil className="h-3.5 w-3.5" />
              {adjusted ? "Edit price" : "Adjust price"}
            </span>
          )}
          {/* Icon-only beside the price pill so the row fits a narrow phone;
              with the pill absent there's room for the word. */}
          <Button
            variant="ghost"
            size={onEditPrice ? "icon" : "sm"}
            className={cn(
              "h-9 text-destructive hover:text-destructive",
              onEditPrice ? "w-9" : "text-xs"
            )}
            onClick={stop(onRemove)}
            aria-label={`Remove ${item.name}`}
          >
            <Trash2 className={onEditPrice ? "h-4 w-4" : "mr-1 h-3.5 w-3.5"} />
            {!onEditPrice && "Remove"}
          </Button>
        </div>
      </div>
    </div>
  );
}
