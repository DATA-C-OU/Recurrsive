/** POST /api/auth/setup — first-run admin creation; signs the new admin in via the session cookie. */
import type { NextRequest } from 'next/server';
import { exchangeCredentials } from '@/lib/server/auth-handlers';

export function POST(request: NextRequest) {
  return exchangeCredentials(request, '/api/v1/setup');
}
