import { db, type SyncQueueEntry } from "./db";
import { createClient } from "@/lib/supabase/client";
import {
  processCheckout,
  type CheckoutInput,
} from "@/lib/checkout/actions";

/**
 * Sync Engine — manages offline-to-online data synchronisation.
 * ─────────────────────────────────────────────────────────────────────────────
 * - All transactions written to IndexedDB first
 * - Sync queue with exponential backoff handles re-transmission
 * - Server deduplicates using offline_id (UNIQUE constraint)
 * - Special table_name "__checkout__" replays a CheckoutInput payload
 *   through the `processCheckout` server action on reconnect, preserving
 *   the original transactional semantics (stock, items, payments, loyalty).
 */

const CHECKOUT_TABLE = "__checkout__";

const MAX_RETRIES = 5;
const BASE_DELAY_MS = 1000;

export class SyncEngine {
  private isRunning = false;
  private onlineListener: (() => void) | null = null;

  /** Start listening for connectivity changes */
  start() {
    if (typeof window === "undefined") return;

    this.onlineListener = () => {
      if (navigator.onLine) {
        this.processQueue();
      }
    };

    window.addEventListener("online", this.onlineListener);

    // Process any pending items on start
    if (navigator.onLine) {
      this.processQueue();
    }
  }

  /** Stop listening */
  stop() {
    if (this.onlineListener) {
      window.removeEventListener("online", this.onlineListener);
      this.onlineListener = null;
    }
  }

  /** Add an entry to the sync queue */
  async enqueue(entry: Omit<SyncQueueEntry, "id" | "retry_count" | "created_at">) {
    await db.syncQueue.add({
      ...entry,
      retry_count: 0,
      created_at: new Date().toISOString(),
    });

    // Try to sync immediately if online
    if (navigator.onLine) {
      this.processQueue();
    }
  }

  /** Process all pending items in the queue */
  async processQueue() {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      const pendingItems = await db.syncQueue
        .where("retry_count")
        .below(MAX_RETRIES)
        .sortBy("created_at");

      for (const item of pendingItems) {
        if (!navigator.onLine) break;
        await this.processItem(item);
      }
    } finally {
      this.isRunning = false;
    }
  }

  /** Process a single sync queue item */
  private async processItem(item: SyncQueueEntry) {
    const supabase = createClient();

    try {
      // Synthetic "table" for full transactional checkouts — replays the
      // original processCheckout server action with the offline payload.
      if (item.table_name === CHECKOUT_TABLE && item.operation === "insert") {
        const result = await processCheckout(
          item.payload as unknown as CheckoutInput
        );
        if (!result.ok) {
          // Treat dedupe-style errors (already synced) as success.
          if (/duplicate|offline_id/i.test(result.error)) {
            await db.syncQueue.delete(item.id!);
          } else {
            throw new Error(result.error);
          }
        } else {
          await db.syncQueue.delete(item.id!);
          await db.orders
            .where("offline_id")
            .equals(item.offline_id)
            .modify({ sync_status: "synced", id: result.order_id });
        }
        return;
      }

      switch (item.operation) {
        case "insert": {
          const { error } = await supabase
            .from(item.table_name)
            .insert(item.payload);

          if (error) {
            // Check for duplicate (already synced via offline_id)
            if (error.code === "23505") {
              // Unique violation — already exists, remove from queue
              await db.syncQueue.delete(item.id!);
              return;
            }
            throw error;
          }
          break;
        }
        case "update": {
          const { error } = await supabase
            .from(item.table_name)
            .update(item.payload)
            .eq("offline_id", item.offline_id);

          if (error) throw error;
          break;
        }
        case "delete": {
          const { error } = await supabase
            .from(item.table_name)
            .delete()
            .eq("offline_id", item.offline_id);

          if (error) throw error;
          break;
        }
      }

      // Success — remove from queue and update local order sync_status
      await db.syncQueue.delete(item.id!);

      if (item.table_name === "orders") {
        await db.orders
          .where("offline_id")
          .equals(item.offline_id)
          .modify({ sync_status: "synced" });
      }
    } catch (error: unknown) {
      // Increment retry count with exponential backoff
      const retryCount = (item.retry_count || 0) + 1;
      const errorMessage = error instanceof Error ? error.message : "Unknown error";

      await db.syncQueue.update(item.id!, {
        retry_count: retryCount,
        last_error: errorMessage,
      });

      if (retryCount < MAX_RETRIES) {
        const delay = BASE_DELAY_MS * Math.pow(2, retryCount);
        setTimeout(() => this.processItem({ ...item, retry_count: retryCount }), delay);
      }
    }
  }

  /** Get count of pending sync items */
  async getPendingCount(): Promise<number> {
    return db.syncQueue.count();
  }

  /** Get all failed items (max retries reached) */
  async getFailedItems(): Promise<SyncQueueEntry[]> {
    return db.syncQueue
      .where("retry_count")
      .aboveOrEqual(MAX_RETRIES)
      .toArray();
  }
}

/** Singleton sync engine instance */
export const syncEngine = new SyncEngine();
