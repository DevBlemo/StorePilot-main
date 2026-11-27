"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff, CloudUpload, RefreshCw, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  useFailedSyncCount,
  useOnlineStatus,
  usePendingSyncCount,
  resetFailedSyncRetries,
  retrySyncNow,
} from "@/hooks/use-offline";
import { syncEngine } from "@/lib/offline/sync-engine";

/**
 * POS top-bar badge that reflects network + sync state.
 *
 *   Synced     → green (online + zero queue)
 *   Pending N  → amber (queue not empty but online)
 *   Offline    → red  (browser reports offline)
 *   Failed     → destructive with action  (retry exceeded for at least one item)
 *
 * Click for a popover with retry controls.
 */
export function OfflineStatusBadge() {
  const online = useOnlineStatus();
  const pending = usePendingSyncCount();
  const failed = useFailedSyncCount();
  const [retrying, setRetrying] = useState(false);

  // Engine is started once per page load; idempotent.
  useEffect(() => {
    syncEngine.start();
    return () => syncEngine.stop();
  }, []);

  let label: string;
  let variant: "success" | "warning" | "destructive" | "default" = "success";
  let Icon = Wifi;

  if (!online) {
    label = "Offline";
    variant = "destructive";
    Icon = WifiOff;
  } else if (failed > 0) {
    label = `${failed} failed`;
    variant = "destructive";
    Icon = AlertTriangle;
  } else if (pending > 0) {
    label = `Syncing ${pending}`;
    variant = "warning";
    Icon = CloudUpload;
  } else {
    label = "Synced";
    variant = "success";
    Icon = Wifi;
  }

  async function handleRetry() {
    setRetrying(true);
    try {
      if (failed > 0) await resetFailedSyncRetries();
      await retrySyncNow();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Sync status: ${label}`}>
          {/* Icon-only on phones, where the top bar has no room for words —
              the colour still says online/offline at a glance. */}
          <Badge variant={variant} className="cursor-pointer gap-1 px-1.5 sm:px-2.5">
            <Icon className="h-3 w-3" />
            <span className="hidden sm:inline">{label}</span>
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <div className="space-y-3 text-sm">
          <div>
            <p className="font-semibold">Sync status</p>
            <p className="text-xs text-muted-foreground">
              {online ? "Connected to the server." : "No network. Sales are saved locally and will upload when you're back online."}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-md bg-muted px-2 py-1.5">
              <p className="text-muted-foreground">Pending</p>
              <p className="text-base font-semibold">{pending}</p>
            </div>
            <div className="rounded-md bg-muted px-2 py-1.5">
              <p className="text-muted-foreground">Failed</p>
              <p className="text-base font-semibold">{failed}</p>
            </div>
          </div>
          <Button
            size="sm"
            className="w-full"
            disabled={retrying || (!online && pending === 0 && failed === 0) || (pending === 0 && failed === 0)}
            onClick={handleRetry}
          >
            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
            Retry sync now
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
