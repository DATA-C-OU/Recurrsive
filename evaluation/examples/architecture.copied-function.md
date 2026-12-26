# `architecture.copied-function`

## TypeScript

As found, in `src/orders.ts`:

```ts
function pageOf(url: URL): { from: number; size: number } {
  const size = Number(url.searchParams.get('size') ?? 20);
  const page = Number(url.searchParams.get('page') ?? 1);
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw new RangeError('size is a whole number from 1 to 100');
  }
  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');
  return { from: (page - 1) * size, size };
}

export const listOrders = (url: URL, all: string[]) => all.slice(pageOf(url).from, pageOf(url).from + pageOf(url).size);
```

As found, in `src/customers.ts`:

```ts
function paging(url: URL): { from: number; size: number } {
  const size = Number(url.searchParams.get('size') ?? 20);
  const page = Number(url.searchParams.get('page') ?? 1);
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw new RangeError('size is a whole number from 1 to 100');
  }
  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');
  return { from: (page - 1) * size, size };
}

export const listCustomers = (url: URL, all: string[]) => all.slice(paging(url).from).slice(0, paging(url).size);
```

As advised, in `src/paging.ts`:

```ts
export function pageOf(url: URL): { from: number; size: number } {
  const size = Number(url.searchParams.get('size') ?? 20);
  const page = Number(url.searchParams.get('page') ?? 1);
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw new RangeError('size is a whole number from 1 to 100');
  }
  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');
  return { from: (page - 1) * size, size };
}
```

As advised, in `src/orders.ts`:

```ts
import { pageOf } from './paging.js';

export const listOrders = (url: URL, all: string[]) => all.slice(pageOf(url).from, pageOf(url).from + pageOf(url).size);
```

As advised, in `src/customers.ts`:

```ts
import { pageOf } from './paging.js';

export const listCustomers = (url: URL, all: string[]) => all.slice(pageOf(url).from).slice(0, pageOf(url).size);
```

## Python

As found, in `app/orders.py`:

```python
def page_of(args: dict) -> tuple[int, int]:
    size = int(args.get("size", 20))
    page = int(args.get("page", 1))
    if not 1 <= size <= 100:
        raise ValueError("size is a whole number from 1 to 100")
    if page * size > 10_000:
        raise ValueError(f"page {page} of {size} is past the 10,000 that can be listed")
    return (page - 1) * size, size


def list_orders(args: dict, orders: list) -> list:
    start, size = page_of(args)
    return orders[start:start + size]
```

As found, in `app/customers.py`:

```python
def paging(args: dict) -> tuple[int, int]:
    size = int(args.get("size", 20))
    page = int(args.get("page", 1))
    if not 1 <= size <= 100:
        raise ValueError("size is a whole number from 1 to 100")
    if page * size > 10_000:
        raise ValueError(f"page {page} of {size} is past the 10,000 that can be listed")
    return (page - 1) * size, size


def list_customers(args: dict, customers: list) -> dict:
    start, size = paging(args)
    return {"customers": customers[start:start + size], "total": len(customers)}
```

As advised, in `app/paging.py`:

```python
def page_of(args: dict) -> tuple[int, int]:
    size = int(args.get("size", 20))
    page = int(args.get("page", 1))
    if not 1 <= size <= 100:
        raise ValueError("size is a whole number from 1 to 100")
    if page * size > 10_000:
        raise ValueError(f"page {page} of {size} is past the 10,000 that can be listed")
    return (page - 1) * size, size
```

As advised, in `app/orders.py`:

```python
from app.paging import page_of


def list_orders(args: dict, orders: list) -> list:
    start, size = page_of(args)
    return orders[start:start + size]
```

As advised, in `app/customers.py`:

```python
from app.paging import page_of


def list_customers(args: dict, customers: list) -> dict:
    start, size = page_of(args)
    return {"customers": customers[start:start + size], "total": len(customers)}
```

## Go

As found, in `orders/list.go`:

```go
package orders

import (
	"net/url"
	"strconv"
)

func pageOf(q url.Values) (from, size int) {
	size, err := strconv.Atoi(q.Get("size"))
	if err != nil || size < 1 || size > 100 {
		size = 20
	}
	page, err := strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 {
		page = 1
	}
	return (page - 1) * size, size
}

func List(q url.Values, all []string) []string {
	from, size := pageOf(q)
	return all[from : from+size]
}
```

As found, in `customers/list.go`:

```go
package customers

import (
	"net/url"
	"strconv"
)

func paging(q url.Values) (from, size int) {
	size, err := strconv.Atoi(q.Get("size"))
	if err != nil || size < 1 || size > 100 {
		size = 20
	}
	page, err := strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 {
		page = 1
	}
	return (page - 1) * size, size
}

func List(q url.Values, all []string) (shown []string, total int) {
	from, size := paging(q)
	return all[from : from+size], len(all)
}
```

As advised, in `paging/paging.go`:

```go
package paging

import (
	"net/url"
	"strconv"
)

func Of(q url.Values) (from, size int) {
	size, err := strconv.Atoi(q.Get("size"))
	if err != nil || size < 1 || size > 100 {
		size = 20
	}
	page, err := strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 {
		page = 1
	}
	return (page - 1) * size, size
}
```

As advised, in `orders/list.go`:

```go
package orders

import (
	"net/url"

	"example.com/shop/paging"
)

func List(q url.Values, all []string) []string {
	from, size := paging.Of(q)
	return all[from : from+size]
}
```

As advised, in `customers/list.go`:

```go
package customers

import (
	"net/url"

	"example.com/shop/paging"
)

func List(q url.Values, all []string) (shown []string, total int) {
	from, size := paging.Of(q)
	return all[from : from+size], len(all)
}
```
