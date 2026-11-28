/** POST /api/auth/login — exchange username/password for an HttpOnly session cookie. */
import type { NextRequest } from 'next/server';
import { exchangeCredentials } from '@/lib/server/auth-handlers';

export function POST(request: NextRequest) {
  return exchangeCredentials(request, '/api/v1/auth/login');
}
