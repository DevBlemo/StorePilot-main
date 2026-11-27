"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useOpenTimeClock,
  useRecentTimeClock,
  type TimeClockEntryWithEmployee,
} from "@/hooks/use-time-clock";
import {
  clockInAction,
  clockOutAction,
  correctTimeClockEntryAction,
} from "@/lib/timeclock/actions";
import { useStaff } from "@/hooks/use-staff";
import { useAuthStore } from "@/stores/auth-store";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";

export function TimeClockClient() {
  const me = useAuthStore((s) => s.user);
  const branchId = useAuthStore((s) => s.currentBranch?.id ?? null);
  const { data: openEntry } = useOpenTimeClock(me?.id);
  const { data: recent } = useRecentTimeClock();
  const { data: staff } = useStaff();
  const queryClient = useQueryClient();

  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<TimeClockEntryWithEmployee | null>(null);
  const [punchEmployeeId, setPunchEmployeeId] = useState("");

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["time_clock"] });
  }

  async function handleSelfPunch(action: "in" | "out") {
    if (!me) return;
    setPending(true);
    const result =
      action === "in"
        ? await clockInAction({ employee_id: me.id, branch_id: branchId })
        : await clockOutAction({ employee_id: me.id });
    setPending(false);
    if (!result.ok) {
      toast.error(
        action === "in" ? "Couldn't clock in" : "Couldn't clock out",
        { description: result.error }
      );
      return;
    }
    toast.success(action === "in" ? "Clocked in" : "Clocked out");
    invalidate();
  }

  async function handleManagerPunch(action: "in" | "out") {
    if (!punchEmployeeId) {
      toast.error("Pick an employee to punch");
      return;
    }
    setPending(true);
    const result =
      action === "in"
        ? await clockInAction({
            employee_id: punchEmployeeId,
            branch_id: branchId,
          })
        : await clockOutAction({ employee_id: punchEmployeeId });
    setPending(false);
    const employee = staff?.find((s) => s.id === punchEmployeeId);
    const employeeName = employee
      ? `${employee.first_name} ${employee.last_name}`.trim()
      : undefined;
    if (!result.ok) {
      toast.error(
        action === "in" ? "Couldn't clock in" : "Couldn't clock out",
        {
          description: employeeName
            ? `${employeeName}: ${result.error}`
            : result.error,
        }
      );
      return;
    }
    toast.success(action === "in" ? "Clocked in" : "Clocked out", {
      description: employeeName,
    });
    invalidate();
    setPunchEmployeeId("");
  }

  function formatDateTime(date: string | null) {
    if (!date) return "N/A";
    return new Date(date).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatHours(min?: number | null) {
    if (min == null) return "N/A";
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}h ${m}m`;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="shrink-0" asChild>
          <Link href="/employees" aria-label="Back to staff">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Time clock</h1>
          <p className="text-sm text-muted-foreground">
            Hours tracked separately from cash-handling shifts.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Self punch */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4" /> My time clock
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {openEntry ? (
              <>
                <div className="rounded-md border bg-success-subtle p-3">
                  <p className="text-sm font-medium">Currently on the clock</p>
                  <p className="text-xs text-muted-foreground">
                    Since {formatDateTime(openEntry.clocked_in_at)}
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  className="w-full"
                  onClick={() => handleSelfPunch("out")}
                  disabled={pending}
                >
                  {pending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="mr-2 h-4 w-4" />
                  )}
                  Clock out
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                className="w-full"
                onClick={() => handleSelfPunch("in")}
                disabled={pending}
              >
                {pending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="mr-2 h-4 w-4" />
                )}
                Clock in
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Manager punch */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Punch on behalf</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select value={punchEmployeeId} onValueChange={setPunchEmployeeId}>
              <SelectTrigger>
                <SelectValue placeholder="Pick employee" />
              </SelectTrigger>
              <SelectContent>
                {staff?.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.first_name} {s.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleManagerPunch("in")}
                disabled={pending || !punchEmployeeId}
              >
                <LogIn className="mr-2 h-4 w-4" /> In
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleManagerPunch("out")}
                disabled={pending || !punchEmployeeId}
              >
                <LogOut className="mr-2 h-4 w-4" /> Out
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Totals card placeholder — fast Sum derived client-side. */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Last 30 entries (org)</CardTitle>
          </CardHeader>
          <CardContent>
            {recent && recent.length > 0 ? (
              <div className="space-y-1.5 text-sm">
                <p>
                  <span className="text-muted-foreground">Total time:</span>{" "}
                  {formatHours(
                    recent.reduce(
                      (sum, e) => sum + (e.total_minutes ?? 0),
                      0
                    )
                  )}
                </p>
                <p>
                  <span className="text-muted-foreground">Open right now:</span>{" "}
                  {recent.filter((e) => !e.clocked_out_at).length}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No entries yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent log */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent activity</CardTitle>
        </CardHeader>
        <CardContent>
          {!recent || recent.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              No clock activity yet.
            </p>
          ) : (
            <div className="space-y-2">
              {recent.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 rounded-md border p-3"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-secondary text-muted-foreground">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">
                        {entry.profiles
                          ? `${entry.profiles.first_name} ${entry.profiles.last_name}`
                          : "Unknown"}
                      </span>
                      {!entry.clocked_out_at && (
                        <Badge variant="warning">on the clock</Badge>
                      )}
                      {entry.is_manual && (
                        <Badge variant="secondary">edited</Badge>
                      )}
                      {entry.branches && (
                        <Badge variant="outline" className="max-w-full gap-1">
                          <Building2 className="h-3 w-3" />
                          <span className="truncate">{entry.branches.name}</span>
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(entry.clocked_in_at)} →{" "}
                      {formatDateTime(entry.clocked_out_at ?? null)} ·{" "}
                      {formatHours(entry.total_minutes)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0 sm:h-8 sm:w-8"
                    aria-label="Edit entry"
                    onClick={() => setEditing(entry)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {editing && (
        <CorrectTimeClockDialog
          entry={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            invalidate();
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function CorrectTimeClockDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: TimeClockEntryWithEmployee;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [inAt, setInAt] = useState(entry.clocked_in_at.slice(0, 16));
  const [outAt, setOutAt] = useState(
    entry.clocked_out_at ? entry.clocked_out_at.slice(0, 16) : ""
  );
  const [notes, setNotes] = useState(entry.notes ?? "");
  const [pending, setPending] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!inAt) {
      toast.error("Clock-in time is required");
      return;
    }
    setPending(true);
    const result = await correctTimeClockEntryAction({
      entry_id: entry.id,
      clocked_in_at: new Date(inAt).toISOString(),
      clocked_out_at: outAt ? new Date(outAt).toISOString() : null,
      notes: notes.trim() || undefined,
    });
    setPending(false);
    if (!result.ok) {
      toast.error("Couldn't save the correction", { description: result.error });
      return;
    }
    toast.success("Time entry corrected");
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Correct entry</DialogTitle>
          <DialogDescription>
            Adjust clock-in/out times. Saved as a manual edit in the audit log.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cIn">Clocked in at</Label>
            <Input
              id="cIn"
              type="datetime-local"
              value={inAt}
              onChange={(e) => setInAt(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cOut">Clocked out at</Label>
            <Input
              id="cOut"
              type="datetime-local"
              value={outAt}
              onChange={(e) => setOutAt(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cNotes">Notes</Label>
            <Input
              id="cNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reason for correction"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
