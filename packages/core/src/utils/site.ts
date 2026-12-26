/** The product's own site, for what leads there: a rule in a SARIF file, on the command line. */

export const PRODUCT_SITE = 'https://recurrsive.com';

/** The page of a rule: what it finds and what it advises in an example, how sure it is, and how to leave it out. */
export const rulePage = (ruleId: string): string => `${PRODUCT_SITE}/docs/rules/${ruleId.split('.').map(encodeURIComponent).join('/')}`;
