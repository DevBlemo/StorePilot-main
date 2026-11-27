"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useCapabilityAllowed } from "@/lib/capabilities/hooks";
import { downloadCsv } from "@/lib/utils/csv";

/**
 * CSV export button for report pages and the transactions list.
 *
 * Enforces the `reports.full_export` plan capability (softly): without it
 * the button renders disabled with an upgrade hint instead of hiding, so
 * the feature stays discoverable.
 */
export function ExportCsvButton({
  filename,
  getCsv,
  disabled = false,
}: {
  filename: string;
  getCsv: () => string;
  disabled?: boolean;
}) {
  const canExport = useCapabilityAllowed("reports.full_export");

  const button = (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || !canExport}
      onClick={() => downloadCsv(filename, getCsv())}
    >
      <Download className="mr-1.5 h-3.5 w-3.5" />
      Export CSV
    </Button>
  );

  if (canExport) return button;
  return (
    <TooltipProvider>
      <Tooltip>
        {/* span wrapper — disabled buttons don't fire tooltip events */}
        <TooltipTrigger asChild>
          <span tabIndex={0}>{button}</span>
        </TooltipTrigger>
        <TooltipContent>CSV export is available on higher plans</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
