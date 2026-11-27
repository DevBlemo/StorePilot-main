"use client";

import { createContext, useContext } from "react";

/** Mirror of AccessState in @/lib/billing/access (kept local so this client
 *  module never imports the server-only access helper). */
export type AccessState = "active" | "grace" | "locked";

/** Client-visible slice of the subscription access state. */
export type SubscriptionContextValue = {
  state: AccessState;
  locked: boolean;
  status: string;
  planCode: string | null;
  planLabel: string | null;
  graceUntil: string | null;
  graceDaysLeft: number | null;
  currentPeriodEnd: string | null;
};

const SubscriptionContext = createContext<SubscriptionContextValue>({
  state: "active",
  locked: false,
  status: "active",
  planCode: null,
  planLabel: null,
  graceUntil: null,
  graceDaysLeft: null,
  currentPeriodEnd: null,
});

export function SubscriptionProvider({
  value,
  children,
}: {
  value: SubscriptionContextValue;
  children: React.ReactNode;
}) {
  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription(): SubscriptionContextValue {
  return useContext(SubscriptionContext);
}
