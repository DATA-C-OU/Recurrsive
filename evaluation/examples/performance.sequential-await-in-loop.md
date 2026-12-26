# `performance.sequential-await-in-loop`

## TypeScript

As found, in `src/export.ts`:

```ts
import { upload } from './storage.js';

export async function uploadAll(files: string[]) {
  for (const file of files) {
    await upload(file);
  }
}
```

As advised:

```ts
import pLimit from 'p-limit';
import { upload } from './storage.js';

const eightAtOnce = pLimit(8);

export async function uploadAll(files: string[]) {
  await Promise.all(files.map((file) => eightAtOnce(() => upload(file))));
}
```

Beside it, `src/storage.ts`:

```ts
export async function upload(file: string): Promise<void> {
  await fetch(`https://files.example.com/${file}`, { method: 'PUT', signal: AbortSignal.timeout(5_000) });
}
```

## Python

As found, in `app/export.py`:

```python
from app.storage import upload


async def upload_all(files: list[str]) -> None:
    for file in files:
        await upload(file)
```

As advised:

```python
import asyncio

from app.storage import upload

EIGHT_AT_ONCE = asyncio.Semaphore(8)


async def bounded(file: str) -> None:
    async with EIGHT_AT_ONCE:
        await upload(file)


async def upload_all(files: list[str]) -> None:
    await asyncio.gather(*(bounded(file) for file in files))
```

Beside it, `app/storage.py`:

```python
import httpx

client = httpx.AsyncClient(timeout=5)


async def upload(file: str) -> None:
    await client.put(f"https://files.example.com/{file}")
```
