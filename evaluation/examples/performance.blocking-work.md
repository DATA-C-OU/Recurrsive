# `performance.blocking-work`

## TypeScript

As found, in `src/server.ts`:

```ts
import { readFileSync } from 'node:fs';
import express from 'express';

const app = express();

app.get('/terms', (_req, res) => {
  res.type('html').send(readFileSync('pages/terms.html', 'utf8'));
});
```

As advised:

```ts
import { readFile } from 'node:fs/promises';
import express from 'express';

const app = express();

app.get('/terms', async (_req, res) => {
  res.type('html').send(await readFile('pages/terms.html', 'utf8'));
});
```

## Python

As found, in `app/main.py`:

```python
import requests
from fastapi import FastAPI

app = FastAPI()


@app.get("/rates")
async def rates():
    return requests.get("https://rates.example.com/today", timeout=5).json()
```

As advised:

```python
import httpx
from fastapi import FastAPI

app = FastAPI()
client = httpx.AsyncClient(timeout=5)


@app.get("/rates")
async def rates():
    answer = await client.get("https://rates.example.com/today")
    return answer.json()
```
