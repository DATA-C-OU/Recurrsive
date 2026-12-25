/** POST /api/auth/link: use a link an admin handed over (join, or a new password); whoever used it is signed in, by the session cookie. */
import type { NextRequest } from 'next/server';
import { exchangeCredentials } from '@/lib/server/auth-handlers';

export function POST(request: NextRequest) {
  return exchangeCredentials(request, '/api/v1/links/use');
}
