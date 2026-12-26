# `reliability.fix-missed-copy`

## TypeScript

As found, in `src/invoice.ts`:

```ts
export function invoiceNumber(year: number, last: string | undefined) {
  const prefix = `INV-${year}-`;
  const known = last?.startsWith(prefix) ? last : undefined;
  const digits = known?.slice(prefix.length) ?? '0';
  const next = Number.parseInt(digits, 10) + 1;
  if (Number.isNaN(next)) {
    throw new Error(`not a number we gave: ${last}`);
  }
  const written = String(next).padStart(6, '0');
  return prefix + written;
}
```

As found, in `src/credit-note.ts`:

```ts
export function creditNoteNumber(year: number, last: string | undefined) {
  const prefix = `INV-${year}-`;
  const known = last?.startsWith(prefix) ? last : undefined;
  const digits = known?.slice(prefix.length) ?? '0';
  const next = Number.parseInt(digits) + 1;
  if (Number.isNaN(next)) {
    throw new Error(`not a number we gave: ${last}`);
  }
  const written = String(next).padStart(6, '0');
  return prefix + written;
}
```

```history
Ana, 1 commit, the last 9 days ago: fix: a number that begins with zeros is read as decimal
  src/invoice.ts
```

As advised, in `src/numbers.ts`:

```ts
/** The number after the last one given in a year: `INV-2026-000042`. */
export function nextNumber(year: number, last: string | undefined) {
  const prefix = `INV-${year}-`;
  const known = last?.startsWith(prefix) ? last : undefined;
  const digits = known?.slice(prefix.length) ?? '0';
  const next = Number.parseInt(digits, 10) + 1;
  if (Number.isNaN(next)) {
    throw new Error(`not a number we gave: ${last}`);
  }
  const written = String(next).padStart(6, '0');
  return prefix + written;
}
```

As advised, in `src/invoice.ts`:

```ts
export { nextNumber as invoiceNumber } from './numbers.js';
```

As advised, in `src/credit-note.ts`:

```ts
export { nextNumber as creditNoteNumber } from './numbers.js';
```

Beside it, `src/index.ts`:

```ts
import { creditNoteNumber } from './credit-note.js';
import { invoiceNumber } from './invoice.js';

console.log(invoiceNumber(2026, undefined), creditNoteNumber(2026, undefined));
```

Before the fix, `src/invoice.ts`:

```ts
export function invoiceNumber(year: number, last: string | undefined) {
  const prefix = `INV-${year}-`;
  const known = last?.startsWith(prefix) ? last : undefined;
  const digits = known?.slice(prefix.length) ?? '0';
  const next = Number.parseInt(digits) + 1;
  if (Number.isNaN(next)) {
    throw new Error(`not a number we gave: ${last}`);
  }
  const written = String(next).padStart(6, '0');
  return prefix + written;
}
```
