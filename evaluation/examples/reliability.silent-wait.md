# `reliability.silent-wait`

## TypeScript

As found, in `src/ready.ts`:

```ts
import { isReady } from './db.js';

export async function waitForDatabase() {
  for (let i = 0; i < 30; i++) {
    if (await isReady()) break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}
```

As advised:

```ts
import { isReady } from './db.js';

export async function waitForDatabase() {
  for (let i = 0; i < 30; i++) {
    if (await isReady()) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error('the database was not ready after 30 seconds');
}
```

Beside it, `src/db.ts`:

```ts
export const isReady = async (): Promise<boolean> => true;
```
