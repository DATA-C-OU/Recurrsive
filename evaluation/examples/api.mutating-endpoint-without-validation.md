# `api.mutating-endpoint-without-validation`

## TypeScript

As found, in `src/orders.ts`:

```ts
import express from 'express';
import { save } from './store.js';

const app = express();
app.use(express.json());

app.post('/orders', (req, res) => {
  save(req.body);
  res.status(201).end();
});
```

As advised:

```ts
import express from 'express';
import { z } from 'zod';
import { save } from './store.js';

const app = express();
app.use(express.json());

const Order = z.strictObject({ product: z.string(), quantity: z.number().int().positive() });

app.post('/orders', (req, res) => {
  const order = Order.safeParse(req.body);
  if (!order.success) return res.status(400).json({ error: order.error.issues });
  save(order.data);
  res.status(201).end();
});
```

Beside it, `src/store.ts`:

```ts
export const orders: unknown[] = [];
export const save = (order: unknown): void => { orders.push(order); };
```

## Python

As found, in `app/main.py`:

```python
from fastapi import FastAPI, Request

from app.store import save

app = FastAPI()


@app.post("/orders", status_code=201)
async def add(request: Request):
    save(await request.json())
```

As advised:

```python
from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, PositiveInt

from app.store import save

app = FastAPI()


class Order(BaseModel):
    model_config = ConfigDict(extra="forbid")
    product: str
    quantity: PositiveInt


@app.post("/orders", status_code=201)
async def add(order: Order):
    save(order.model_dump())
```

Beside it, `app/store.py`:

```python
orders: list[dict] = []


def save(order: dict) -> None:
    orders.append(order)
```
