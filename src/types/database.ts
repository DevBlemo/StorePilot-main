/**
 * StorePilot Database Types
 * ─────────────────────────────────────────────────────────────────────────────
 * Multi-tenant schema: every entity is scoped to an organisation (tenant).
 * These types map directly to the Supabase PostgreSQL schema defined in
 * `supabase/migrations/00001_foundation.sql`.
 *
 * Field names match SQL columns exactly so Supabase queries can be typed
 * end-to-end without translation layers.
 */

// ─── Enums ───────────────────────────────────────────────────────────────────

export type OrgPlan = "starter" | "growth" | "enterprise";

export type IndustryType =
  | "retail"
  | "supermarket"
  | "pharmacy"
  | "restaurant"
  | "wholesale"
  | "custom";

/** Built-in roles + any custom role name (stored as text in DB) */
export type UserRole = string;

export type OrderStatus =
  | "draft"
  | "confirmed"
  | "completed"
  | "refunded"
  | "voided";

export type OrderSource = "pos" | "online" | "phone";

export type SyncStatus = "synced" | "pending" | "conflict";

export type PaymentMethod =
  | "cash"
  | "card"
  | "mobile_money"
  | "bank_transfer"
  | "store_credit"
  | "cheque"
  | "other";

export type PaymentStatus = "pending" | "completed" | "failed" | "refunded";

export type AdjustmentReason =
  | "damage"
  | "theft"
  | "count_correction"
  | "return"
  | "transfer_in"
  | "transfer_out"
  | "received"
  | "production_in"
  | "production_out"
  | "other";

export type CashMovementType = "pay_in" | "pay_out" | "drop" | "refund";

export type TransferStatus = "draft" | "in_transit" | "received" | "cancelled";

export type StockTakeStatus = "draft" | "submitted" | "cancelled";

export type LoyaltyEvent = "earn" | "redeem" | "reverse" | "adjust";

// ─── Feature Flags ───────────────────────────────────────────────────────────

export interface TenantFeatureFlags {
  enable_batch_expiry_tracking: boolean;
  enable_loyalty_program: boolean;
  enable_table_management: boolean;
  enable_kitchen_display: boolean;
  enable_purchase_orders: boolean;
  enable_credit_management: boolean;
  enable_multi_currency: boolean;
  enable_ai_forecasting: boolean;
  enable_whatsapp_integration: boolean;
  enable_prescription_logging: boolean;
  enable_weight_based_pricing: boolean;
  enable_tiered_pricing: boolean;
  enable_delivery_management: boolean;
  max_branches: number;
  max_users: number;
  max_products: number;
}

// ─── Settings & Theme ────────────────────────────────────────────────────────

export interface OrgSettings {
  currency: string;
  locale: string;
  timezone: string;
  tax_label: string;
  default_tax_rate: number;
  tax_inclusive_pricing: boolean;
  receipt_header: string;
  receipt_footer: string;
  invoice_prefix: string;
  invoice_next_number: number;
  low_stock_threshold: number;
  allow_negative_stock: boolean;
  require_customer_for_credit: boolean;
  cashier_max_discount_percent: number;
  refund_requires_manager_pin: boolean;
  auto_print_receipt: boolean;
  theme: TenantTheme;
  payment_methods_enabled: PaymentMethod[];
  notifications?: NotificationPrefs;
  loyalty?: LoyaltySettings;
  invoice_template?: InvoiceTemplate;
}

/** Per-org branding + boilerplate applied to every generated invoice. */
export interface InvoiceTemplate {
  /** Override the org logo for invoices. Falls back to TenantTheme.logo_url. */
  logo_url?: string;
  /** Hex colour used for the invoice header bar / accent. Falls back to brand primary. */
  primary_color?: string;
  /** Default terms & conditions block (printed verbatim). */
  terms?: string;
  /** Footer block printed below the line items (e.g. bank details, thank-you). */
  footer?: string;
  /** Label for the signature line ("Authorised Signatory"). */
  signature_label?: string;
  /** Optional signature image URL (PNG with transparent bg). */
  signature_url?: string;
  /** Show the company tax ID / VAT number. */
  show_tax_id?: boolean;
  tax_id?: string;
  /** "Payment details" block printed in the footer (bank, mobile money,
      cheque instructions). Persisted as `bank_details` for back-compat with
      pre-rename data; surfaced in the UI as "Payment Details". */
  bank_details?: string;

  // ── Look and layout (all optional; see src/lib/invoices/template.ts) ──
  /** Overall design. Defaults to "classic", the original look. */
  style?: InvoiceStyle;
  /** Typeface family for the whole document. */
  font?: InvoiceFont;
  logo_size?: "sm" | "md" | "lg";
  /** Print the business name beside the logo. Off when the logo has it. */
  show_business_name?: boolean;

  // ── Business details printed in the header ──
  business_address?: string;
  business_phone?: string;
  business_email?: string;
  business_website?: string;

  // ── Wording ──
  /** Heading on a sent invoice, e.g. "Tax invoice". Defaults to "Invoice". */
  document_title?: string;
  /** Heading over the customer block. Defaults to "Billed to". */
  bill_to_label?: string;

  // ── What to show ──
  show_tax_column?: boolean;
  show_item_descriptions?: boolean;
  show_payment_history?: boolean;
  show_status_badge?: boolean;
  /** The small "Generated by StorePilot" line, and the email equivalent. */
  show_powered_by?: boolean;
}

export type InvoiceStyle = "classic" | "modern" | "minimal" | "bold";
export type InvoiceFont = "sans" | "serif" | "mono";

export interface LoyaltySettings {
  /** Points earned per 1 unit of currency spent (e.g. 1 = 1 point per GHS). */
  earn_points_per_unit: number;
  /** Currency value of one point at redemption (e.g. 0.01 = 1 point = 0.01 GHS). */
  redeem_value_per_point: number;
  /** Optional minimum points required before any redemption is allowed. */
  min_redeem_points?: number;
}

export interface NotificationPrefs {
  /**
   * Fallback destination for org-wide alerts. Stock alerts prefer the
   * `stock_notification_recipients` list; this address is used only when that
   * list is empty, and the account owner's email when this is empty too.
   */
  notification_email: string;
  /** Master switch for reorder-point / low-stock emails. */
  low_stock_alert: boolean;
  /**
   * Master switch for out-of-stock emails. Optional because orgs that saved
   * their preferences before 00083 have no value stored — absent reads as on,
   * which is what the feature is for.
   */
  out_of_stock_alert?: boolean;
  /**
   * Chase an unresolved low/out episode again after this many days.
   * 0 or absent (the default) announces each episode exactly once.
   */
  stock_alert_repeat_days?: number;
  daily_summary_email: boolean;
  refund_approval_email: boolean;
  new_order_email: boolean;
  failed_sync_alert: boolean;
}

export interface TenantTheme {
  primary_color: string;
  accent_color: string;
  logo_url?: string;
  favicon_url?: string;
  business_name_display: string;
}

// ─── Organisation (Tenant Root) ──────────────────────────────────────────────

export interface Organisation {
  id: string;
  name: string;
  slug: string;
  plan: OrgPlan;
  industry: IndustryType;
  settings: OrgSettings;
  features: TenantFeatureFlags;
  is_active: boolean;
  /**
   * Soft-delete timestamp (00045). NULL = live. Tenant RLS hides
   * soft-deleted orgs from their users; platform admins still see them
   * for the 30-day restoration window. Past 30 days,
   * admin_purge_deleted_orgs() hard-deletes the entire tenant subtree.
   */
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Branch ──────────────────────────────────────────────────────────────────

export interface Branch {
  id: string;
  org_id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  settings: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Profile (extends auth.users) ────────────────────────────────────────────

export interface Profile {
  id: string;
  org_id: string;
  branch_id?: string | null;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  pin_hash?: string | null;
  avatar_url?: string | null;
  is_active: boolean;
  must_change_password?: boolean;
  /** Owner/admin grant to change prices in the POS cart (migration 00088). */
  can_apply_discounts?: boolean;
  /** Owner grant opening the Expenses module to this employee (00101). */
  can_manage_expenses?: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Category ────────────────────────────────────────────────────────────────

export interface Category {
  id: string;
  org_id: string;
  /** Branch this category belongs to. Added in migration 00041. */
  branch_id: string;
  parent_id?: string | null;
  name: string;
  description?: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Product ─────────────────────────────────────────────────────────────────

export type ProductDisplayShape = "square" | "circle" | "scallop" | "hexagon";

export interface Product {
  id: string;
  org_id: string;
  /** Branch this product belongs to. Added in migration 00041. */
  branch_id: string;
  category_id?: string | null;
  name: string;
  description?: string | null;
  base_price: number;
  cost_price: number;
  tax_rate: number;
  unit: string;
  image_url?: string | null;
  /** Hex color (#rrggbb) used on the POS tile when no image is set. */
  display_color?: string | null;
  /** Shape used on the POS tile when no image is set. */
  display_shape?: ProductDisplayShape | null;
  track_inventory: boolean;
  track_expiry: boolean;
  is_active: boolean;
  is_favorite: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  org_id: string;
  name: string;
  price_adjustment: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * A larger packaging unit stacked on top of the product's base unit — the
 * Box that holds 4 of the Packets `products.unit` names. Added in 00080.
 *
 * The base unit is deliberately absent from this table: it stays on
 * `products` (unit / base_price / cost_price), so a product with no rows
 * here is a plain single-unit product and behaves exactly as it always has.
 * Stock is stored in base units everywhere regardless of what's configured.
 */
export interface ProductUnit {
  id: string;
  org_id: string;
  product_id: string;
  /** Display label, e.g. "Box". */
  name: string;
  /** Stable slug stamped onto order lines, e.g. "box". */
  code: string;
  /** Base units contained in one of these. Always > 1. */
  factor: number;
  /** Price for one of this unit. null derives base_price * factor. */
  price?: number | null;
  /** Show stock levels in this unit. At most one per product. */
  is_stock_unit: boolean;
  /** Preselected at the till. At most one per product. */
  is_default_sale_unit: boolean;
  /** false for stock-only packaging that's never sold whole. */
  is_sellable: boolean;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Inventory ───────────────────────────────────────────────────────────────

export interface Inventory {
  id: string;
  org_id: string;
  branch_id: string;
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  reorder_point: number;
  reorder_qty: number;
  created_at: string;
  updated_at: string;
}

export interface InventoryBatch {
  id: string;
  org_id: string;
  inventory_id: string;
  batch_number: string;
  quantity: number;
  expiry_date?: string | null;
  received_at: string;
  created_at: string;
}

export interface StockAdjustment {
  id: string;
  org_id: string;
  branch_id: string;
  product_id: string;
  variant_id?: string | null;
  adjusted_by: string;
  /**
   * ALWAYS in the product's base unit, whatever unit the user typed. Every
   * writer (transfers, stock takes, production, checkout, refunds) and every
   * reader has agreed on that since 00001; the unit_* fields below are
   * display metadata layered on in 00080, not a change of meaning.
   */
  quantity_change: number;
  reason: AdjustmentReason;
  notes?: string | null;
  /** Slug of the unit the movement was entered in. null = base unit. */
  unit_code?: string | null;
  unit_name?: string | null;
  /** Base units per entered unit. Divide quantity_change by this to show
      the figure the user actually typed. 1 for everything pre-00080. */
  unit_factor?: number;
  /** When it happened. Earlier than recorded_at when it was entered late. */
  created_at: string;
  /** When it was actually entered (00099). Set by the database. */
  recorded_at?: string | null;
}

// ─── Stock alerts (00083) ────────────────────────────────────────────────────

/** The two conditions worth emailing about. Mirrors public.stock_alert_level. */
export type StockAlertLevel = "low_stock" | "out_of_stock";

export type StockAlertEventStatus =
  | "pending"
  | "processing"
  | "sent"
  | "failed"
  | "skipped"
  | "stale";

/**
 * One address on the alert distribution list. `branch_id` null means every
 * branch — what an owner or procurement officer wants; a store manager gets
 * a row scoped to their own branch.
 */
export interface StockNotificationRecipient {
  id: string;
  org_id: string;
  branch_id?: string | null;
  email: string;
  name?: string | null;
  /** Free text, purely to tell two addresses apart: "Procurement", "Supplier". */
  role_label?: string | null;
  notify_low_stock: boolean;
  notify_out_of_stock: boolean;
  is_active: boolean;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Per-inventory-row alert state. Read-only to the app — written by the
 * `stock_alert_trigger` on `inventory`.
 */
export interface StockAlertState {
  inventory_id: string;
  org_id: string;
  branch_id: string;
  product_id: string;
  variant_id?: string | null;
  status: "in_stock" | "low_stock" | "out_of_stock";
  /** Highest level already emailed. null = nothing outstanding. */
  notified_level?: StockAlertLevel | null;
  notified_at?: string | null;
  recovered_at?: string | null;
  last_quantity: number;
  last_reorder_point: number;
  updated_at: string;
}

/** A queued transition, drained by /api/cron/stock-alerts. */
export interface StockAlertEvent {
  id: string;
  org_id: string;
  branch_id: string;
  inventory_id: string;
  product_id: string;
  variant_id?: string | null;
  level: StockAlertLevel;
  /** Snapshot at trigger time, in BASE units — the figure the email quotes. */
  quantity: number;
  reorder_point: number;
  previous_status?: string | null;
  trigger_source: "stock_change" | "reminder";
  status: StockAlertEventStatus;
  attempts: number;
  last_error?: string | null;
  notification_id?: string | null;
  created_at: string;
  /** When a drain run took ownership. Drives the stuck-run reclaim. */
  claimed_at?: string | null;
  processed_at?: string | null;
}

/** One email attempted: who it went to, and whether Resend accepted it. */
export interface StockNotification {
  id: string;
  org_id: string;
  branch_id?: string | null;
  level: StockAlertLevel;
  recipients: string[];
  product_count: number;
  subject: string;
  status: "sent" | "failed";
  provider_message_id?: string | null;
  error?: string | null;
  created_at: string;
}

// ─── Customer ────────────────────────────────────────────────────────────────

export interface Customer {
  id: string;
  org_id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  business_name?: string | null;
  tax_id?: string | null;
  credit_limit: number;
  outstanding_balance: number;
  loyalty_points: number;
  loyalty_tier: string;
  preferred_payment?: PaymentMethod | null;
  tags: string[];
  notes?: string | null;
  /** How the customer found the business (migration 00090). */
  acquisition_source?: string | null;
  last_purchase_at?: string | null;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Order ───────────────────────────────────────────────────────────────────

export interface Order {
  id: string;
  org_id: string;
  branch_id: string;
  customer_id?: string | null;
  cashier_id: string;
  status: OrderStatus;
  source: OrderSource;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  notes?: string | null;
  sync_status: SyncStatus;
  offline_id?: string | null;
  /** Still owed on a part-paid sale (migration 00094). Absent before it. */
  balance_due?: number;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  org_id: string;
  product_id: string;
  variant_id?: string | null;
  product_name: string;
  /** Quantity in the unit that was SOLD — boxes if sold by the box. Pairs
      with unit_price so unit_price * quantity is still the line subtotal. */
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  notes?: string | null;
  metadata: Record<string, unknown>;
  /** Slug of the product_units row sold. null = sold in the base unit,
      which is every line predating 00080. */
  unit_code?: string | null;
  unit_name?: string | null;
  /** Base units per sold unit, captured at time of sale. */
  unit_factor?: number;
  /** GENERATED quantity * unit_factor — the stock this line consumed, in
      base units. Use this, never `quantity`, for inventory movement, COGS
      and units-sold reporting. */
  base_quantity?: number;
  created_at: string;
}

// ─── Payment ─────────────────────────────────────────────────────────────────

export interface Payment {
  id: string;
  order_id: string;
  org_id: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  provider_ref?: string | null;
  provider_data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ─── Supplier ────────────────────────────────────────────────────────────────

export interface Supplier {
  id: string;
  org_id: string;
  /** Branch this supplier belongs to. Added in migration 00019. */
  branch_id: string;
  name: string;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  payment_terms?: string | null;
  notes?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Purchase Order ──────────────────────────────────────────────────────────

export type PurchaseOrderStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "received"
  | "cancelled";

export interface PurchaseOrder {
  id: string;
  org_id: string;
  branch_id: string;
  supplier_id: string;
  created_by: string;
  status: PurchaseOrderStatus;
  total_amount: number;
  notes?: string | null;
  expected_at?: string | null;
  received_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PurchaseOrderItem {
  id: string;
  po_id: string;
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  unit_cost: number;
  received_qty: number;
  created_at: string;
}

// ─── Promotion ───────────────────────────────────────────────────────────────

export type PromotionType =
  | "percentage"
  | "fixed"
  | "bogo"
  | "bundle"
  | "min_spend";

export interface Promotion {
  id: string;
  org_id: string;
  /** Branch this promotion runs at. Added in migration 00019. */
  branch_id: string;
  name: string;
  description?: string | null;
  type: PromotionType;
  value: number;
  min_spend?: number | null;
  max_uses?: number | null;
  used_count: number;
  stackable: boolean;
  target_products: string[];
  target_categories: string[];
  starts_at: string;
  ends_at?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Audit Log ───────────────────────────────────────────────────────────────

export interface AuditLog {
  id: string;
  org_id: string;
  /** Branch this event belongs to. NULL for org-wide events (added in 00041). */
  branch_id?: string | null;
  user_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
  ip_address?: string | null;
  created_at: string;
}

// ─── Shift ───────────────────────────────────────────────────────────────────

export interface Shift {
  id: string;
  org_id: string;
  branch_id: string;
  cashier_id: string;
  opened_at: string;
  closed_at?: string | null;
  opening_cash: number;
  closing_cash?: number | null;
  expected_cash?: number | null;
  variance?: number | null;
  notes?: string | null;
  created_at: string;
}

// ─── Cash Management ─────────────────────────────────────────────────────────

export interface CashMovement {
  id: string;
  org_id: string;
  branch_id: string;
  shift_id: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  notes?: string | null;
  recorded_by: string;
  order_id?: string | null;
  created_at: string;
}

export interface ShiftSummary {
  shift_id: string;
  cashier_id: string;
  branch_id: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  closing_cash: number | null;
  expected_cash: number;
  variance: number | null;
  order_count: number;
  sales_cash: number;
  refund_cash: number;
  pay_in: number;
  pay_out: number;
  drops: number;
}

// ─── Transfer Orders ─────────────────────────────────────────────────────────

export interface TransferOrder {
  id: string;
  org_id: string;
  source_branch_id: string;
  destination_branch_id: string;
  status: TransferStatus;
  created_by: string;
  shipped_by?: string | null;
  received_by?: string | null;
  shipped_at?: string | null;
  received_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransferOrderItem {
  id: string;
  transfer_id: string;
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  received_qty?: number | null;
  created_at: string;
}

// ─── Stock Takes ─────────────────────────────────────────────────────────────

export interface StockTake {
  id: string;
  org_id: string;
  branch_id: string;
  status: StockTakeStatus;
  category_id?: string | null;
  created_by: string;
  submitted_by?: string | null;
  submitted_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface StockTakeItem {
  id: string;
  stock_take_id: string;
  product_id: string;
  variant_id?: string | null;
  expected_qty: number;
  counted_qty?: number | null;
  is_counted: boolean;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Production / BOM ────────────────────────────────────────────────────────

export interface ProductionRecipe {
  id: string;
  org_id: string;
  product_id: string;
  variant_id?: string | null;
  yield_quantity: number;
  is_active: boolean;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductionRecipeItem {
  id: string;
  recipe_id: string;
  product_id: string;
  variant_id?: string | null;
  quantity: number;
  notes?: string | null;
  created_at: string;
}

export interface ProductionBatch {
  id: string;
  org_id: string;
  branch_id: string;
  recipe_id: string;
  batches: number;
  output_quantity: number;
  produced_by: string;
  notes?: string | null;
  created_at: string;
}

// ─── Time Clock ──────────────────────────────────────────────────────────────

export interface TimeClockEntry {
  id: string;
  org_id: string;
  branch_id?: string | null;
  employee_id: string;
  clocked_in_at: string;
  clocked_out_at?: string | null;
  total_minutes?: number | null;
  is_manual: boolean;
  manual_by?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Loyalty Ledger ──────────────────────────────────────────────────────────

export interface LoyaltyLedgerEntry {
  id: string;
  org_id: string;
  customer_id: string;
  event: LoyaltyEvent;
  points: number;
  order_id?: string | null;
  amount?: number | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
}

// ─── Invoices ────────────────────────────────────────────────────────────────

export type InvoiceStatus =
  | "draft"
  | "quotation"
  | "sent"
  | "partial"
  | "paid"
  | "overdue"
  | "cancelled";

export type InvoiceRecurringInterval =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly"
  | "yearly";

export interface Invoice {
  id: string;
  org_id: string;
  branch_id?: string | null;
  customer_id?: string | null;
  invoice_number: string;
  status: InvoiceStatus;
  issue_date: string;
  due_date?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  currency: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_amount: number;
  notes?: string | null;
  terms?: string | null;
  footer?: string | null;
  source_order_id?: string | null;
  parent_invoice_id?: string | null;
  is_recurring: boolean;
  recurring_interval?: InvoiceRecurringInterval | null;
  next_run_at?: string | null;
  created_by?: string | null;
  sent_at?: string | null;
  viewed_at?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  product_id?: string | null;
  variant_id?: string | null;
  name: string;
  description?: string | null;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  position: number;
  created_at: string;
}

export interface InvoicePayment {
  id: string;
  invoice_id: string;
  org_id: string;
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  paid_at: string;
  recorded_by?: string | null;
  notes?: string | null;
  created_at: string;
}

// ─── Sync Queue (Offline only — local IndexedDB) ─────────────────────────────

export interface SyncQueueItem {
  id: string;
  table_name: string;
  operation: "insert" | "update" | "delete";
  offline_id: string;
  payload: Record<string, unknown>;
  retry_count: number;
  last_error?: string;
  created_at: string;
}

// ─── Subscription / Capability Architecture ──────────────────────────────────
// Backed by migrations 00032–00037. The application never reads
// plan_capabilities or capability_overrides directly — go through
// `src/lib/capabilities/` for resolution.

export type CapabilityType = "boolean" | "quota" | "enum";
export type QuotaPeriod = "lifetime" | "monthly" | "daily";
export type CapabilityScope = "org" | "branch";

export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "paused"
  | "canceled"
  | "expired";

/** A row from public.capabilities — the atomic catalog. */
export interface Capability {
  key: string;
  label: string;
  description: string | null;
  type: CapabilityType;
  category: string | null;
  /** jsonb — type depends on `type`. boolean → bool, quota → number, enum → string */
  default_value: unknown;
  quota_period: QuotaPeriod | null;
  quota_unit: string | null;
  scope: CapabilityScope;
  is_active: boolean;
  is_beta: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface CapabilityEnumValue {
  capability_key: string;
  value: string;
  label: string;
  rank: number;
}

export interface Plan {
  id: string;
  code: string;
  label: string;
  description: string | null;
  is_active: boolean;
  is_public: boolean;
  sort_order: number;
  monthly_price_cents: number | null;
  yearly_price_cents: number | null;
  currency: string;
  trial_days: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface PlanCapability {
  plan_id: string;
  capability_key: string;
  /** jsonb — same shape as Capability.default_value */
  value: unknown;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string;
  org_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  trial_start: string | null;
  trial_end: string | null;
  current_period_start: string;
  current_period_end: string;
  billing_anchor_day: number;
  cancel_at_period_end: boolean;
  canceled_at: string | null;
  grace_until: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface BranchSubscription {
  branch_id: string;
  org_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CapabilityOverride {
  id: string;
  scope: CapabilityScope;
  org_id: string;
  branch_id: string | null;
  capability_key: string;
  value: unknown;
  reason: string;
  granted_by: string;
  granted_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  metadata: Record<string, unknown>;
}

export type BillingCycle = "monthly" | "yearly";

export type PaymentAttemptStatus =
  | "initiated"
  | "succeeded"
  | "failed"
  | "abandoned";

export interface PaymentAttempt {
  id: string;
  org_id: string;
  plan_id: string;
  initiated_by: string | null;
  billing_cycle: BillingCycle;
  currency: string;
  amount_cents: number;
  provider: string;
  provider_reference: string;
  status: PaymentAttemptStatus;
  provider_payload: Record<string, unknown>;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuotaUsage {
  id: string;
  scope: CapabilityScope;
  org_id: string;
  branch_id: string | null;
  capability_key: string;
  period_start: string;
  period_end: string;
  used_count: number;
  updated_at: string;
}

export interface BillingEvent {
  id: string;
  org_id: string;
  subscription_id: string | null;
  event_type: string;
  from_plan_id: string | null;
  to_plan_id: string | null;
  from_status: SubscriptionStatus | null;
  to_status: SubscriptionStatus | null;
  actor_id: string | null;
  payload: Record<string, unknown>;
  occurred_at: string;
}

/** Where an audit row's actor came from (00044). */
export type AuditActorKind =
  | "platform_admin"
  | "tenant_admin"
  | "tenant_user"
  | "system";

/**
 * Row from public.platform_audit (migration 00044). Replaces the old
 * `CapabilityAuditEntry` (which mapped to the now-dropped capability_audit
 * table). All admin/tenant mutations that touch platform-controlled
 * state write here via `record_platform_audit(...)`.
 */
export interface PlatformAuditEntry {
  id: string;
  // WHO
  actor_id: string | null;
  actor_kind: AuditActorKind;
  actor_role: string | null;
  // WHAT
  entity_type: string;
  entity_id: string;
  action: string;
  // WHERE
  org_id: string | null;
  branch_id: string | null;
  request_ip: string | null;
  request_user_agent: string | null;
  // WHY / DIFF
  reason: string | null;
  before: unknown;
  after: unknown;
  metadata: Record<string, unknown>;
  occurred_at: string;
}

/** @deprecated Renamed to PlatformAuditEntry in 00044. */
export type CapabilityAuditEntry = PlatformAuditEntry;

/**
 * Platform-admin tier. Enum order matters — higher tier strictly
 * includes everything below it (viewer < support < admin < superadmin).
 * Use platform_admin_at_least() in SQL for "≥ this tier" checks.
 */
export type PlatformAdminRole =
  | "viewer"
  | "support"
  | "admin"
  | "superadmin";

export interface PlatformAdmin {
  user_id: string;
  email: string;
  /** Added in migration 00042. New admins default to 'viewer'. */
  role: PlatformAdminRole;
  /** Added in migration 00043. ms-since-epoch when MFA was last verified. */
  last_mfa_at: string | null;
  added_by: string | null;
  added_at: string;
  notes: string | null;
}

/**
 * Time-boxed, audited window where a platform admin is allowed to
 * READ a specific tenant's PII (00046). RLS on profiles, customers,
 * orders, invoices, payments, and tenant audit_logs requires an active
 * session for that org.
 */
export interface SupportSession {
  id: string;
  admin_id: string;
  target_org_id: string;
  reason: string;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
  ended_reason: string | null;
  metadata: Record<string, unknown>;
}

/**
 * Per-admin "view as tenant user" session (00047). Tracks the metadata
 * around an impersonation — the actual auth session lives in Supabase
 * auth (a magic-link sign-in for the target user, opened in an
 * incognito window so the admin's primary session stays intact).
 */
export interface ImpersonationSession {
  id: string;
  admin_id: string;
  target_user_id: string;
  target_org_id: string;
  reason: string;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
  ended_reason: string | null;
  metadata: Record<string, unknown>;
}

// ============================================================================
// Expense management (00078_expense_management.sql)
// ============================================================================

export type ExpenseStatus = "pending" | "approved" | "rejected" | "cancelled";

export type RecurringFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

export type BudgetPeriodType = "monthly" | "quarterly" | "yearly";

/** Operating-expense category. is_system rows are seeded and cannot be deleted. */
export interface ExpenseCategory {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/**
 * Operating-expense ledger row. Never hard-deleted — cancelled instead.
 * expense_date is the business day the money was spent (backdatable);
 * created_at is when it was recorded.
 */
export interface Expense {
  id: string;
  org_id: string;
  branch_id: string | null;
  category_id: string;
  reference: string;
  description: string;
  amount: number;
  currency: string;
  payment_method: PaymentMethod;
  vendor_name: string | null;
  expense_date: string;
  receipt_path: string | null;
  notes: string | null;
  status: ExpenseStatus;
  recurring_expense_id: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
}

/** Recurring-expense template. Never auto-posts; recorded explicitly via RPC. */
export interface RecurringExpense {
  id: string;
  org_id: string;
  branch_id: string | null;
  category_id: string;
  name: string;
  amount: number;
  payment_method: PaymentMethod;
  vendor_name: string | null;
  frequency: RecurringFrequency;
  start_date: string;
  end_date: string | null;
  next_due_date: string;
  is_active: boolean;
  notes: string | null;
  last_recorded_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Spending limit. branch_id null = whole org; category_id null = all categories. */
export interface ExpenseBudget {
  id: string;
  org_id: string;
  branch_id: string | null;
  category_id: string | null;
  amount: number;
  period_type: BudgetPeriodType;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
