# `architecture.change-coupling`

## TypeScript

As found, in `src/server/statuses.ts`:

```ts
/** The statuses an order may have: keep the list of the client the same. */
export const STATUSES = ['new', 'paid', 'sent', 'returned'];
```

As found, in `src/client/filters.ts`:

```ts
export const FILTERS = ['new', 'paid', 'sent', 'returned'].map((status) => ({ status, label: status.toUpperCase() }));
```

```history
Ana, 7 commits, the last 4 days ago: feat: another status
  src/server/statuses.ts
  src/client/filters.ts
```

As advised, in `src/client/filters.ts`:

```ts
import { STATUSES } from '../server/statuses.js';

export const FILTERS = STATUSES.map((status) => ({ status, label: status.toUpperCase() }));
```
