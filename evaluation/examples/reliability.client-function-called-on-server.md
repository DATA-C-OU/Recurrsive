# `reliability.client-function-called-on-server`

## TypeScript

As found, in `app/format.ts`:

```ts
'use client';

export function price(cents: number) {
  return `${(cents / 100).toFixed(2)} €`;
}
```

As found, in `app/page.tsx`:

```tsx
import { price } from './format';

export default function Page() {
  return <main>From {price(1990)}</main>;
}
```

As advised, in `app/format.ts`:

```ts
export function price(cents: number) {
  return `${(cents / 100).toFixed(2)} €`;
}
```

Beside it, `package.json`:

```json
{ "name": "example", "version": "1.0.0", "private": true, "dependencies": { "next": "16.0.0", "react": "19.2.0" } }
```
