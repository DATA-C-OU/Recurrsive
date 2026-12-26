# `reliability.swallowed-error`

## TypeScript

As found, in `src/receipt.ts`:

```ts
import { send } from './mail.js';

export async function sendReceipt(order: { id: string; email: string }) {
  try {
    await send(order.email, `Your order ${order.id}`);
  } catch {}
}
```

As advised:

```ts
import { send } from './mail.js';

export async function sendReceipt(order: { id: string; email: string }) {
  try {
    await send(order.email, `Your order ${order.id}`);
  } catch (error) {
    console.error('the receipt was not sent', { order: order.id, error });
  }
}
```

Beside it, `src/mail.ts`:

```ts
export async function send(to: string, text: string): Promise<void> {
  console.log(to, text);
}
```

## Python

As found, in `app/receipt.py`:

```python
from app.mail import send


def send_receipt(order: dict) -> None:
    try:
        send(order["email"], f"Your order {order['id']}")
    except Exception:
        pass
```

As advised:

```python
import logging

from app.mail import send

log = logging.getLogger(__name__)


def send_receipt(order: dict) -> None:
    try:
        send(order["email"], f"Your order {order['id']}")
    except Exception:
        log.exception("the receipt of order %s was not sent", order["id"])
```

Beside it, `app/mail.py`:

```python
def send(to: str, text: str) -> None:
    print(to, text)
```

## Go

As found, in `receipt.go`:

```go
package main

import "os"

func saveReceipt(path string, text []byte) error {
	err := os.WriteFile(path, text, 0o600)
	if err != nil {
	}
	return nil
}
```

As advised:

```go
package main

import (
	"fmt"
	"os"
)

func saveReceipt(path string, text []byte) error {
	if err := os.WriteFile(path, text, 0o600); err != nil {
		return fmt.Errorf("the receipt was not saved: %w", err)
	}
	return nil
}
```
