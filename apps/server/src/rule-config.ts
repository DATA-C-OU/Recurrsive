/**
 * Which rules this deployment has turned off (Rules page, PUT /api/v1/rules/:id).
 * Read by every analysis, so disabled rules never produce findings.
 */

import { store } from './store.js';

export interface RuleConfig {
  disabled: string[];
  updatedAt?: string;
}

export const RULE_CONFIG_TABLE = 'rule_config';
export const RULE_CONFIG_ID = 'default';

export async function getRuleConfig(): Promise<RuleConfig> {
  return (await store.get<RuleConfig>(RULE_CONFIG_TABLE, RULE_CONFIG_ID)) ?? { disabled: [] };
}
