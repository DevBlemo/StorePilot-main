"use client";

import { useState, useTransition } from "react";
import {
  EyeOff,
  Loader2,
  UserCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ImpersonateUserDialog } from "@/components/admin/impersonate-user-dialog";
import { endImpersonationAction } from "@/lib/admin/impersonation-actions";
import { toast } from "@/lib/toast";
import type { ImpersonationSession } from "@/types/database";

interface UserRow {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  role: string;
  is_active: boolean;
  branch_id: string | null;
}

interface Props {
  /** Org users — empty array if no support session is active. */
  users: UserRow[];
  /** True when the caller has a session for this org. */
  sessionActive: boolean;
  /** Caller's currently-open impersonation, if any. */
  activeImpersonations: ImpersonationSession[];
}

export function OrgUsersList({
  users,
  sessionActive,
  activeImpersonations,
}: Props) {
  const [impersonateTarget, setImpersonateTarget] = useState<
    | { id: string; label: string }
    | null
  >(null);
  const [pending, startTransition] = useTransition();

  const impersonationByUser = new Map(
    activeImpersonations.map((i) => [i.target_user_id, i])
  );

  const endImpersonation = (sessionId: string) => {
    startTransition(async () => {
      const res = await endImpersonationAction(sessionId, "ended_from_users_list");
      if (!res.ok) {
        toast.error("Couldn't end impersonation", { description: res.error });
        return;
      }
      toast.success("Impersonation ended");
    });
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Staff</CardTitle>
          <p className="text-xs text-muted-foreground">
            Active staff accounts in this organisation. Reading these rows
            requires an active support session.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {!sessionActive ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              Start a support session above to see this org&apos;s staff.
            </div>
          ) : users.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No active staff found in this organisation.
            </div>
          ) : (
            /* Name/email/role can't compress far enough for a phone, so the
               table keeps its natural width and scrolls inside this box
               rather than stretching the page. */
            <div className="overflow-x-auto">
              <table className="w-full min-w-lg text-sm">
              <thead className="border-b bg-muted/40 text-left type-label text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Email</th>
                  <th className="px-4 py-2 font-medium">Role</th>
                  <th className="px-4 py-2 text-right font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {users.map((u) => {
                  const label = formatLabel(u);
                  const active = impersonationByUser.get(u.id);
                  return (
                    <tr key={u.id} className="hover:bg-accent/20">
                      <td className="px-4 py-2">
                        <div className="font-medium">{label}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {u.id.slice(0, 8)}…
                        </div>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {u.email ?? (
                          <span className="text-muted-foreground">N/A</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[11px]">
                          {u.role}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-right">
                        {active ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => endImpersonation(active.id)}
                            disabled={pending}
                          >
                            {pending ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <EyeOff className="mr-1 h-3 w-3" />
                            )}
                            End impersonation
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setImpersonateTarget({ id: u.id, label })
                            }
                          >
                            <UserCheck className="mr-1 h-3 w-3" />
                            Impersonate
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {impersonateTarget && (
        <ImpersonateUserDialog
          open
          onOpenChange={(o) => !o && setImpersonateTarget(null)}
          targetUserId={impersonateTarget.id}
          targetUserLabel={impersonateTarget.label}
        />
      )}
    </>
  );
}

function formatLabel(u: UserRow): string {
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
  if (name) return name;
  if (u.email) return u.email;
  return `User ${u.id.slice(0, 8)}`;
}
