# `reliability.defect-prone-file`

## TypeScript

As found, in `src/totals.ts`:

```ts
export const total = (lines: Array<{ price: number; quantity: number }>): number =>
  Math.round(lines.reduce((sum, l) => sum + l.price * l.quantity, 0) * 100) / 100;
```

```history
Ana, 7 commits, the last 5 days ago: fix: the total is wrong by a cent
  src/totals.ts
Ben, 1 commit, the last 20 days ago: fix: a page of the catalog is empty
  src/catalog/page-{1..12}.ts
```

As advised, in `src/totals.test.ts`:

```ts
import { expect, it } from 'vitest';
import { total } from './totals.js';

it('is right to the cent', () => {
  expect(total([{ price: 1.005, quantity: 1 }, { price: 0.1, quantity: 3 }])).toBe(1.31);
});
```

Beside it, `src/index.ts`:

```ts
import { total } from './totals.js';

console.log(total([]));
```

Beside it, `package.json`:

```json
{ "name": "example", "version": "1.0.0", "private": true, "type": "module", "scripts": { "start": "node src/index.ts" }, "devDependencies": { "vitest": "4.0.0" } }
```

Later:

```history
100 days later
Ana, 2 commits, the last 1 day ago: feat: totals by month
  src/months.ts
```
