/** POST /api/auth/invites/:token/accept — accept an invite; signs the new user in via the session cookie. */
import type { NextRequest } from 'next/server';
import { exchangeCredentials } from '@/lib/server/auth-handlers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return exchangeCredentials(request, `/api/v1/invites/${encodeURIComponent(token)}/accept`);
}
