# `architecture.oversized-module`

## TypeScript

As found, in `src/shop.ts`:

```ts
export const prices = new Map<string, number>();
export const customers = new Map<string, string>();
export const orders: string[] = [];
// … 1,600 lines more
```

As advised, in `src/shop.ts`:

```ts
export { prices } from './shop/prices.js';
export { customers } from './shop/customers.js';
export { orders } from './shop/orders.js';
```

As advised, in `src/shop/prices.ts`:

```ts
export const prices = new Map<string, number>();
// … 600 lines more
```

As advised, in `src/shop/customers.ts`:

```ts
export const customers = new Map<string, string>();
// … 500 lines more
```

As advised, in `src/shop/orders.ts`:

```ts
export const orders: string[] = [];
// … 500 lines more
```

Beside it, `package.json`:

```json
{ "name": "example", "version": "1.0.0", "type": "module", "main": "src/shop.ts" }
```
