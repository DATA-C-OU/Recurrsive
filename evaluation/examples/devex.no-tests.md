# `devex.no-tests`

## Any language

As found, in `src/total.ts`:

```ts
export const total = (prices: number[]): number => prices.reduce((sum, p) => sum + p, 0);
```

As advised, in `src/total.test.ts`:

```ts
import { expect, it } from 'vitest';
import { total } from './total.js';

it('adds what was ordered', () => {
  expect(total([5, 10])).toBe(15);
  expect(total([])).toBe(0);
});
```

Beside it, `src/part-{1..20}.ts`:

```ts
export const part = {n};
```

Beside it, `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "devDependencies": { "vitest": "4.0.0" } }
```
