# `architecture.unused-export`

## TypeScript

As found, in `src/money.ts`:

```ts
export const euros = (cents: number): string => `${(cents / 100).toFixed(2)} €`;

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
```

As advised:

```ts
export const euros = (cents: number): string => `${(cents / 100).toFixed(2)} €`;
```

Beside it, `src/index.ts`:

```ts
import { euros } from './money.js';

console.log(euros(1990));
```

Beside it, `package.json`:

```json
{ "name": "example", "version": "1.0.0", "private": true, "type": "module", "scripts": { "start": "node src/index.ts" } }
```
