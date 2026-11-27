"use client";

import { useMemo } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import { useBranches } from "@/hooks/use-branches";
import { useCapabilities } from "@/lib/capabilities/hooks";
import { useSubscription } from "@/components/providers/subscription-provider";
import { asBoolean } from "@/lib/capabilities/types";
import type { CapabilityKey } from "@/lib/capabilities/keys";
import { NAV_SECTIONS, type NavSection } from "@/lib/nav/sections";

export type VisibleSection = NavSection & {
  /** Where the sidebar row goes: the first tab this user can open. */
  href: string;
};

/**
 * The sections and tabs this user can see: their permissions, the org's
 * plan, and the subscription state all have to allow it. A section with no
 * visible tab is dropped, so nobody gets a sidebar row that leads to a
 * "no access" page.
 */
export function useNavSections(): VisibleSection[] {
  const { hasBo, grantOnly } = usePermissions();
  const { data: capabilities } = useCapabilities();
  const { locked } = useSubscription();
  const { data: branches } = useBranches();
  // Unknown while loading: keep the tab rather than have it pop in.
  const singleBranch = branches !== undefined && branches.length < 2;

  return useMemo(() => {
    // While capabilities load, allow: page guards redirect on a mismatch,
    // and a brief extra item beats items popping in.
    const hasCap = (key: CapabilityKey | undefined) => {
      if (!key || !capabilities) return true;
      const resolved = capabilities[key];
      return resolved ? asBoolean(resolved) : false;
    };

    return NAV_SECTIONS.flatMap((section) => {
      if (locked && section.lockable) return [];
      // In the back office only through an individual grant: just the
      // granted module, no Home or other open-to-all sections.
      if (grantOnly && section.permission === null) return [];
      const tabs = section.tabs.filter((t) => {
        const permission = t.permission ?? section.permission;
        if (t.multiBranch && singleBranch) return false;
        return (!permission || hasBo(permission)) && hasCap(t.capability);
      });
      if (tabs.length === 0) return [];
      return [{ ...section, tabs, href: tabs[0].href }];
    });
  }, [hasBo, grantOnly, capabilities, locked, singleBranch]);
}
