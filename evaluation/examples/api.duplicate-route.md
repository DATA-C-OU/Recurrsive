# `api.duplicate-route`

## TypeScript

As found, in `src/server.ts`:

```ts
import express from 'express';

const app = express();

app.get('/orders', (_req, res) => { res.json([]); });
app.get('/customers', (_req, res) => { res.json([]); });
app.get('/orders', (_req, res) => { res.json({ orders: [], total: 0 }); });
```

As advised:

```ts
import express from 'express';

const app = express();

app.get('/orders', (_req, res) => { res.json({ orders: [], total: 0 }); });
app.get('/customers', (_req, res) => { res.json([]); });
```

## Python

As found, in `app/main.py`:

```python
from flask import Flask

app = Flask(__name__)


@app.get("/orders")
def orders():
    return []


@app.get("/orders")
def orders_with_total():
    return {"orders": [], "total": 0}
```

As advised:

```python
from flask import Flask

app = Flask(__name__)


@app.get("/orders")
def orders():
    return {"orders": [], "total": 0}
```

## Go

As found, in `main.go`:

```go
package main

import "net/http"

func orders(w http.ResponseWriter, _ *http.Request)          { w.Write([]byte("[]")) }
func ordersWithTotal(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{"orders":[],"total":0}`)) }

func main() {
	http.HandleFunc("GET /orders", orders)
	http.HandleFunc("GET /orders", ordersWithTotal)
}
```

As advised:

```go
package main

import "net/http"

func orders(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{"orders":[],"total":0}`)) }

func main() {
	http.HandleFunc("GET /orders", orders)
}
```
