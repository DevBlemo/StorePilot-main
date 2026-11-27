import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type { PaymentMethod } from "@/types/database";
import { agreedUnitPrice } from "@/lib/pos/price-adjust";

/**
 * Cart store — manages the active POS checkout session.
 * Designed to work fully offline using local state.
 * The cart generates a client-side offline_id (UUID) for deduplication on sync.
 */

export interface CartItem {
  id: string;
  product_id: string;
  variant_id?: string;
  name: string;
  /** In the unit being sold — 2 means two boxes when the box unit is picked. */
  quantity: number;
  /** Price of ONE of the sold unit, so unit_price * quantity stays the line
      subtotal and none of the money maths below had to change. */
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total: number;
  notes?: string;
  metadata?: Record<string, unknown>;
  /** Pack size being sold (a `product_units.code`). undefined/null = the
      product's base unit. The server re-resolves the factor from this code;
      the two fields below are for display only. */
  unit_code?: string | null;
  unit_name?: string | null;
  /** Base units per sold unit — drives the "= 8 packets" hint in the cart.
      Never sent as authority; checkout looks it up again. */
  unit_factor?: number;
  /** The product's own unit label, carried so the cart can spell out what a
      pack line costs the shelf without re-fetching the product. */
  base_unit_name?: string;
  /**
   * Negotiated price for ONE sold unit, when the cashier changed it.
   * `unit_price` keeps the catalogue price. A lower price is booked as this
   * line's discount — (unit_price − agreed) × quantity — so every report
   * that already reads discounts sees it. A higher price is charged as the
   * line's price with no discount (see chargedUnitPrice). Kept per unit, not
   * as a line total, so it follows the quantity when that changes.
   */
  agreed_unit_price?: number | null;
  /** Why the price was changed, if the cashier said. */
  price_reason?: string | null;
  /** Cost of ONE sold unit, for the "not below cost" floor. Never shown to a
      cashier; null when the product has no cost price. */
  cost_unit_price?: number | null;
}

export interface CartPayment {
  method: PaymentMethod;
  amount: number;
  reference?: string;
}

/**
 * What survives a reload (lib/pos/terminal-persistence.ts). Totals are
 * recomputed on restore rather than stored, so a snapshot can't carry
 * figures that disagree with its own lines. Payments are left out: they
 * belong to the checkout being entered, not to the cart.
 */
export type CartSnapshot = Pick<
  CartState,
  | "items"
  | "customer_id"
  | "customer_name"
  | "customer_loyalty_points"
  | "offline_id"
  | "notes"
  | "order_discount"
  | "loyalty_points_redeemed"
>;

export function cartSnapshot(state: CartState): CartSnapshot {
  return {
    items: state.items,
    customer_id: state.customer_id,
    customer_name: state.customer_name,
    customer_loyalty_points: state.customer_loyalty_points,
    offline_id: state.offline_id,
    notes: state.notes,
    order_discount: state.order_discount,
    loyalty_points_redeemed: state.loyalty_points_redeemed,
  };
}

interface CartState {
  items: CartItem[];
  customer_id: string | null;
  customer_name: string | null;
  customer_loyalty_points: number;
  offline_id: string;
  notes: string;
  payments: CartPayment[];
  order_discount: number;
  /** Loyalty points the customer has redeemed against this cart. Pre-debited
      from their balance via the redeem RPC; restored if the cart is cleared
      without checkout. */
  loyalty_points_redeemed: number;

  // Computed
  subtotal: number;
  totalDiscount: number;
  totalTax: number;
  grandTotal: number;
  totalPaid: number;
  changeDue: number;
  itemCount: number;

  // Actions
  addItem: (item: Omit<CartItem, "id" | "total" | "tax_amount">) => void;
  updateItemQuantity: (itemId: string, quantity: number) => void;
  updateItemPrice: (itemId: string, price: number) => void;
  /** Switch a line between pack sizes, repricing it to the new unit. */
  updateItemUnit: (
    itemId: string,
    unit: {
      code: string | null;
      name: string | null;
      factor: number;
      price: number;
    }
  ) => void;
  updateItemDiscount: (itemId: string, discount: number) => void;
  /** Set a negotiated price for one sold unit, or null to restore the
      catalogue price. Validation (permission, floor) is the caller's job and
      the server's — the store only does the arithmetic. */
  setItemAgreedPrice: (
    itemId: string,
    agreed: number | null,
    reason?: string | null
  ) => void;
  /** Agree one price for everything in the cart, before tax, shared across
      the lines in proportion to their catalogue prices. Null restores them. */
  setSaleAgreedTotal: (total: number | null, reason?: string | null) => void;
  removeItem: (itemId: string) => void;
  setCustomer: (
    id: string | null,
    name: string | null,
    loyaltyPoints?: number
  ) => void;
  setNotes: (notes: string) => void;
  setOrderDiscount: (discount: number) => void;
  applyLoyaltyRedemption: (
    discount: number,
    pointsRedeemed: number
  ) => void;
  addPayment: (payment: CartPayment) => void;
  removePayment: (index: number) => void;
  clearCart: () => void;
  /** Replace the cart with a saved snapshot (resume after a reload). */
  hydrate: (snapshot: CartSnapshot) => void;
}

/**
 * A line with its money fields recomputed from quantity and price. The one
 * place a negotiated price turns into a discount, so a quantity change can't
 * leave a stale discount behind.
 */
function reprice(i: CartItem): CartItem {
  const agreed = i.agreed_unit_price;
  const discount =
    agreed !== null && agreed !== undefined
      ? Math.max(0, i.unit_price - agreed) * i.quantity
      : i.discount_amount;
  const net = chargedUnitPrice(i) * i.quantity - discount;
  return { ...i, discount_amount: discount, tax_amount: net * i.tax_rate, total: net };
}

/**
 * What one unit is charged at before any discount: the catalogue price, or
 * the agreed price when the cashier raised it. A raised price is a higher
 * line price, never a negative discount, so discount totals stay honest.
 */
export function chargedUnitPrice(i: CartItem): number {
  const agreed = i.agreed_unit_price;
  return agreed !== null && agreed !== undefined && agreed > i.unit_price
    ? agreed
    : i.unit_price;
}

function withAgreedPrice(i: CartItem, agreed: number | null, reason?: string | null): CartItem {
  // Back to the catalogue price — or "agreed" at exactly that price,
  // which is the same thing and shouldn't be recorded as an adjustment.
  if (agreed === null || Math.abs(agreed - i.unit_price) < 0.005) {
    return reprice({
      ...i,
      agreed_unit_price: null,
      price_reason: null,
      discount_amount: 0,
    });
  }
  return reprice({
    ...i,
    agreed_unit_price: agreed,
    price_reason: reason?.trim() || null,
  });
}

function recalculate(items: CartItem[], orderDiscount: number, payments: CartPayment[]) {
  const subtotal = items.reduce((sum, item) => sum + chargedUnitPrice(item) * item.quantity, 0);
  const totalItemDiscount = items.reduce((sum, item) => sum + item.discount_amount, 0);
  const totalDiscount = totalItemDiscount + orderDiscount;
  const taxableAmount = subtotal - totalDiscount;
  const totalTax = items.reduce((sum, item) => {
    const itemSubtotal = chargedUnitPrice(item) * item.quantity - item.discount_amount;
    return sum + itemSubtotal * item.tax_rate;
  }, 0);
  const grandTotal = Math.max(0, taxableAmount + totalTax);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const changeDue = Math.max(0, totalPaid - grandTotal);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return { subtotal, totalDiscount, totalTax, grandTotal, totalPaid, changeDue, itemCount };
}

function createInitialState() {
  return {
    items: [] as CartItem[],
    customer_id: null as string | null,
    customer_name: null as string | null,
    customer_loyalty_points: 0,
    offline_id: uuidv4(),
    notes: "",
    payments: [] as CartPayment[],
    order_discount: 0,
    loyalty_points_redeemed: 0,
    subtotal: 0,
    totalDiscount: 0,
    totalTax: 0,
    grandTotal: 0,
    totalPaid: 0,
    changeDue: 0,
    itemCount: 0,
  };
}

export const useCartStore = create<CartState>((set, get) => ({
  ...createInitialState(),

  addItem: (item) => {
    const state = get();
    // The pack size is part of the line's identity: two boxes and three loose
    // packets of the same product are two lines at two prices, and collapsing
    // them into "5" would misprice the sale and misreport what was sold.
    const existing = state.items.find(
      (i) =>
        i.product_id === item.product_id &&
        i.variant_id === item.variant_id &&
        (i.unit_code ?? null) === (item.unit_code ?? null)
    );

    let newItems: CartItem[];
    if (existing) {
      newItems = state.items.map((i) =>
        i.id === existing.id
          ? reprice({ ...i, quantity: i.quantity + item.quantity })
          : i
      );
    } else {
      const newItem = reprice({ ...item, id: uuidv4(), tax_amount: 0, total: 0 });
      newItems = [...state.items, newItem];
    }

    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  updateItemQuantity: (itemId, quantity) => {
    const state = get();
    if (quantity <= 0) {
      const newItems = state.items.filter((i) => i.id !== itemId);
      set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
      return;
    }
    const newItems = state.items.map((i) =>
      i.id === itemId ? reprice({ ...i, quantity }) : i
    );
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  updateItemPrice: (itemId, price) => {
    const state = get();
    const newItems = state.items.map((i) =>
      i.id === itemId
        ? {
            ...i,
            unit_price: price,
            tax_amount: (price * i.quantity - i.discount_amount) * i.tax_rate,
            total: price * i.quantity - i.discount_amount,
          }
        : i
    );
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  updateItemUnit: (itemId, unit) => {
    const state = get();
    const target = state.items.find((i) => i.id === itemId);
    if (!target) return;

    // Switching into a pack that's already on the cart merges the two lines
    // rather than leaving a duplicate the cashier has to notice and clean up.
    const twin = state.items.find(
      (i) =>
        i.id !== itemId &&
        i.product_id === target.product_id &&
        i.variant_id === target.variant_id &&
        (i.unit_code ?? null) === unit.code
    );

    let newItems: CartItem[];
    if (twin) {
      const quantity = twin.quantity + target.quantity;
      newItems = state.items
        .filter((i) => i.id !== itemId)
        .map((i) =>
          i.id === twin.id ? reprice({ ...i, quantity }) : i
        );
    } else {
      newItems = state.items.map((i) =>
        i.id === itemId
          ? reprice({
              ...i,
              unit_code: unit.code,
              unit_name: unit.name,
              cost_unit_price:
                i.cost_unit_price !== null &&
                i.cost_unit_price !== undefined &&
                i.unit_factor
                  ? (i.cost_unit_price / i.unit_factor) * unit.factor
                  : i.cost_unit_price,
              unit_factor: unit.factor,
              unit_price: unit.price,
              // A price agreed for a packet means nothing for a box.
              agreed_unit_price: null,
              price_reason: null,
              discount_amount: 0,
            })
          : i
      );
    }

    set({
      items: newItems,
      ...recalculate(newItems, state.order_discount, state.payments),
    });
  },

  updateItemDiscount: (itemId, discount) => {
    const state = get();
    const newItems = state.items.map((i) =>
      i.id === itemId
        ? {
            ...i,
            discount_amount: discount,
            tax_amount: (i.unit_price * i.quantity - discount) * i.tax_rate,
            total: i.unit_price * i.quantity - discount,
          }
        : i
    );
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  setItemAgreedPrice: (itemId, agreed, reason) => {
    const state = get();
    const newItems = state.items.map((i) =>
      i.id === itemId ? withAgreedPrice(i, agreed, reason) : i
    );
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  setSaleAgreedTotal: (total, reason) => {
    const state = get();
    const newItems = state.items.map((i) =>
      withAgreedPrice(
        i,
        total === null ? null : agreedUnitPrice("sale", total, i, state.items),
        reason
      )
    );
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  removeItem: (itemId) => {
    const state = get();
    const newItems = state.items.filter((i) => i.id !== itemId);
    set({ items: newItems, ...recalculate(newItems, state.order_discount, state.payments) });
  },

  setCustomer: (id, name, loyaltyPoints = 0) =>
    set({
      customer_id: id,
      customer_name: name,
      customer_loyalty_points: loyaltyPoints,
      // Switching customers wipes any pending redemption — the points were
      // debited from the previous customer's balance and the calling code is
      // responsible for surfacing that to the cashier.
      loyalty_points_redeemed: 0,
    }),

  setNotes: (notes) => set({ notes }),

  setOrderDiscount: (discount) => {
    const state = get();
    set({ order_discount: discount, ...recalculate(state.items, discount, state.payments) });
  },

  applyLoyaltyRedemption: (discount, pointsRedeemed) => {
    const state = get();
    // Stack the redemption discount on top of any existing order_discount so
    // the cashier can keep applying manual discounts independently.
    const newOrderDiscount = state.order_discount + discount;
    set({
      order_discount: newOrderDiscount,
      loyalty_points_redeemed: state.loyalty_points_redeemed + pointsRedeemed,
      customer_loyalty_points: Math.max(
        0,
        state.customer_loyalty_points - pointsRedeemed
      ),
      ...recalculate(state.items, newOrderDiscount, state.payments),
    });
  },

  addPayment: (payment) => {
    const state = get();
    const newPayments = [...state.payments, payment];
    set({ payments: newPayments, ...recalculate(state.items, state.order_discount, newPayments) });
  },

  removePayment: (index) => {
    const state = get();
    const newPayments = state.payments.filter((_, i) => i !== index);
    set({ payments: newPayments, ...recalculate(state.items, state.order_discount, newPayments) });
  },

  clearCart: () => set(createInitialState()),

  hydrate: (snapshot) => {
    const items = (snapshot.items ?? []).map(reprice);
    set({
      ...createInitialState(),
      ...snapshot,
      items,
      // Keep the snapshot's offline_id: it is this sale's identity, and
      // re-submitting under it is what makes a retried checkout idempotent.
      offline_id: snapshot.offline_id || createInitialState().offline_id,
      ...recalculate(items, snapshot.order_discount ?? 0, []),
    });
  },
}));
