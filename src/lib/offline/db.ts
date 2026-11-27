import Dexie, { type EntityTable } from "dexie";

/**
 * StorePilot Offline Database (IndexedDB via Dexie.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * This is the local database on each POS device. All transactions are written
 * here first, then synced to Supabase when connectivity is available.
 *
 * Per PRD: "All transactions written locally first, then synced to Supabase
 * when connectivity is available."
 *
 * The sync queue tracks pending changes for upload to the server.
 */

// ─── Local table interfaces (subset of server schema for offline use) ────────

export interface LocalProduct {
  id: string;
  org_id: string;
  name: string;
  category_id?: string;
  category_name?: string;
  base_price: number;
  cost_price?: number;
  tax_rate: number;
  unit_of_measure: string;
  track_inventory: boolean;
  track_expiry: boolean;
  is_active: boolean;
  is_favorite: boolean;
  image_url?: string;
  display_color?: string;
  display_shape?: string;
  metadata?: Record<string, unknown>;
  quantity?: number; // denormalized from inventory for offline search
  /**
   * Pack sizes, denormalised so the till can still offer "box or packet?"
   * with no connection. Non-indexed, so no Dexie version bump is needed and
   * existing cached rows simply read as undefined — a single-unit product,
   * which is exactly what they were.
   *
   * Display only: the factor here prices and labels the line, but the server
   * re-resolves it from the catalogue when the queued sale replays.
   */
  units?: LocalProductUnit[];
  last_synced_at: string;
}

export interface LocalProductUnit {
  code: string;
  name: string;
  factor: number;
  price: number | null;
  is_stock_unit: boolean;
  is_default_sale_unit: boolean;
  is_sellable: boolean;
  sort_order: number;
}

export interface LocalCustomer {
  id: string;
  org_id: string;
  name: string;
  phone?: string;
  email?: string;
  loyalty_points: number;
  loyalty_tier: string;
  outstanding_balance: number;
  credit_limit: number;
  last_synced_at: string;
}

export interface LocalOrder {
  id: string;
  offline_id: string;
  org_id: string;
  branch_id: string;
  customer_id?: string;
  cashier_id: string;
  order_number: string;
  status: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  source: string;
  sync_status: "synced" | "pending" | "conflict";
  items: LocalOrderItem[];
  payments: LocalPayment[];
  notes?: string;
  created_at: string;
}

export interface LocalOrderItem {
  product_id: string;
  variant_id?: string;
  product_name: string;
  /** In the unit sold — pairs with unit_price, as on the server. */
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_amount: number;
  total: number;
  notes?: string;
  /** Pack this line was rung up in. The queued CheckoutInput carries the
      same code; this copy is what the on-device receipt reads from. */
  unit_code?: string | null;
  unit_name?: string | null;
  unit_factor?: number;
}

export interface LocalPayment {
  method: string;
  amount: number;
  reference?: string;
  /** Method-specific capture (cash tendered/change, MoMo network) —
      mirrors payments.provider_data. Non-indexed: no Dexie version bump. */
  provider_data?: Record<string, unknown>;
  status: string;
}

export interface SyncQueueEntry {
  id?: number; // auto-increment
  table_name: string;
  operation: "insert" | "update" | "delete";
  offline_id: string;
  payload: Record<string, unknown>;
  retry_count: number;
  last_error?: string;
  created_at: string;
}

export interface LocalSettings {
  key: string;
  value: string;
}

// ─── Database Definition ─────────────────────────────────────────────────────

export class StorePilotDB extends Dexie {
  products!: EntityTable<LocalProduct, "id">;
  customers!: EntityTable<LocalCustomer, "id">;
  orders!: EntityTable<LocalOrder, "id">;
  syncQueue!: EntityTable<SyncQueueEntry, "id">;
  settings!: EntityTable<LocalSettings, "key">;

  constructor() {
    super("storepilot-db");

    // Version 2 dropped two product indexes the till no longer uses; Dexie
    // removes them from devices still on version 1 when they next open.
    this.version(2).stores({
      // Indexed fields for fast lookups
      products:
        "id, org_id, category_id, name, is_active, is_favorite, last_synced_at",
      customers:
        "id, org_id, name, phone, email, last_synced_at",
      orders:
        "id, offline_id, org_id, branch_id, sync_status, status, created_at",
      syncQueue:
        "++id, table_name, offline_id, retry_count, created_at",
      settings:
        "key",
    });
  }
}

/** Singleton database instance */
export const db = new StorePilotDB();
