# `security.privileged-query-from-request`

## TypeScript

As found, in `app/api/files/route.ts`:

```ts
import { createClient } from '@supabase/supabase-js';

const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function DELETE(request: Request) {
  const { id } = await request.json();
  await admin.from('files').delete().eq('id', id);
  return new Response(null, { status: 204 });
}
```

As advised:

```ts
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function DELETE(request: Request) {
  const { id } = await request.json();
  // The signed-in person's own client: row-level security decides which files are theirs
  const jar = await cookies();
  const db = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { cookies: { getAll: () => jar.getAll() } });
  await db.from('files').delete().eq('id', id);
  return new Response(null, { status: 204 });
}
```
