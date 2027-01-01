/**
 * The command line's installer at the address a person knows, this
 * dashboard's: the server beside it writes it, told that address.
 */

import type { NextRequest } from 'next/server';
import { passOnAsAsked } from '@/lib/server/pass-on';

export const GET = (request: NextRequest) => passOnAsAsked(request, '/install.ps1');
