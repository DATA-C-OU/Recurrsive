/** GET /api/auth/sso/complete — where the API server sends the browser once the assertion is verified. */
import type { NextRequest } from 'next/server';
import { completeSso } from '@/lib/server/auth-handlers';

export function GET(request: NextRequest) {
  return completeSso(request);
}
