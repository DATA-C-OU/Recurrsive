/** On an answer the dashboard's own server gives in place of the API server's, when that one could not be reached. */

import { PRODUCT } from '@/lib/product';
export const AWAY_HEADER = `x-${PRODUCT.id}-away`;
