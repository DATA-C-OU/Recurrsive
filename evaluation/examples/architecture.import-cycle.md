# `architecture.import-cycle`

## TypeScript

As found, in `src/order.ts`:

```ts
import { customerName } from './customer.js';

export interface Order { id: string; customer: string }
export const title = (order: Order): string => `${order.id} for ${customerName(order.customer)}`;
```

As found, in `src/customer.ts`:

```ts
import { title, type Order } from './order.js';

export const customerName = (id: string): string => id.toUpperCase();
export const lastOrder = (orders: Order[]): string => title(orders[orders.length - 1]!);
```

As advised, in `src/customer.ts`:

```ts
export const customerName = (id: string): string => id.toUpperCase();
```

As advised, in `src/last-order.ts`:

```ts
import { title, type Order } from './order.js';

export const lastOrder = (orders: Order[]): string => title(orders[orders.length - 1]!);
```

As advised, in `src/index.ts`:

```ts
export { lastOrder } from './last-order.js';
```

Beside it, `src/index.ts`:

```ts
export { lastOrder } from './customer.js';
```

Beside it, `package.json`:

```json
{ "name": "example", "version": "1.0.0", "type": "module", "main": "src/index.ts" }
```

## Python

As found, in `app/order.py`:

```python
from app.customer import customer_name


def title(order: dict) -> str:
    return f"{order['id']} for {customer_name(order['customer'])}"
```

As found, in `app/customer.py`:

```python
from app.order import title


def customer_name(id: str) -> str:
    return id.upper()


def last_order(orders: list[dict]) -> str:
    return title(orders[-1])
```

As advised, in `app/customer.py`:

```python
def customer_name(id: str) -> str:
    return id.upper()
```

As advised, in `app/last_order.py`:

```python
from app.order import title


def last_order(orders: list[dict]) -> str:
    return title(orders[-1])
```
