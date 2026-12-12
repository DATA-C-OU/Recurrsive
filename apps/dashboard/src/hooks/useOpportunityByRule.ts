"use client";

import { useMemo } from "react";
import { useLiveApi } from "@/hooks/useApi";
import { getOpportunities, ruleOf, type Opportunity } from "@/lib/api";

/**
 * The opportunity each rule's findings belong to, in the latest analysis: a
 * finding is what one rule detected, and its opportunity is where the decision
 * about it is recorded. Undefined while loading or when the list could not be read.
 */
export function useOpportunityByRule(): ReadonlyMap<string, Opportunity> | undefined {
  const state = useLiveApi(() => getOpportunities({ limit: 200 }), []);
  return useMemo(
    () => (state.data ? new Map(state.data.data.map((o) => [ruleOf(o), o] as const)) : undefined),
    [state.data],
  );
}
