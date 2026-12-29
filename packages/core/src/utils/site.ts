import { PRODUCT } from '../product.js';

/** The page of a rule on the product's own site: what it finds and what it advises in an example, how sure it is, and how to leave it out. */
export const rulePage = (ruleId: string): string => `${PRODUCT.site}/docs/rules/${ruleId.split('.').map(encodeURIComponent).join('/')}`;
