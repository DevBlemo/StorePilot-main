"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/offline/db";
import { syncEngine } from "@/lib/offline/sync-engine";

/**
 * Reactive online/offline status. SSR-safe (defaults to online during
 * server render; updates on the client once mounted).
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    function up() { setOnline(true); }
    function down() { setOnline(false); }
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  return online;
}

/** Number of pending sync queue items (orders/customers awaiting upload). */
export function usePendingSyncCount(): number {
  const count = useLiveQuery(() => db.syncQueue.count(), [], 0);
  return count ?? 0;
}

/** Items that hit max retries and won't auto-retry until the user opts in. */
export function useFailedSyncCount(): number {
  const count = useLiveQuery(
    () => db.syncQueue.where("retry_count").aboveOrEqual(5).count(),
    [],
    0
  );
  return count ?? 0;
}

/** Force the sync engine to retry every queued item right now. */
export function retrySyncNow(): Promise<void> {
  return syncEngine.processQueue();
}

/** Clear retry counters on failed items so they're picked up again. */
export async function resetFailedSyncRetries(): Promise<number> {
  return db.syncQueue
    .where("retry_count")
    .aboveOrEqual(5)
    .modify({ retry_count: 0, last_error: undefined });
}
