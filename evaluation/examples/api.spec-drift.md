# `api.spec-drift`

## TypeScript

As found, in `src/server.ts`:

```ts
import express from 'express';

const app = express();

app.get('/orders', (_req, res) => { res.json([]); });
app.get('/orders/:id', (req, res) => { res.json({ id: req.params.id }); });
```

As found, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
```

As advised, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
  /orders/{id}:
    get:
      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
      responses: { '200': { description: One order } }
```

## Python

As found, in `app/main.py`:

```python
from flask import Flask

app = Flask(__name__)


@app.get("/orders")
def orders():
    return []


@app.get("/orders/<id>")
def order(id: str):
    return {"id": id}
```

As found, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
```

As advised, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
  /orders/{id}:
    get:
      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
      responses: { '200': { description: One order } }
```

## Go

As found, in `main.go`:

```go
package main

import "net/http"

func orders(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("[]")) }
func order(w http.ResponseWriter, r *http.Request)  { w.Write([]byte(r.PathValue("id"))) }

func main() {
	http.HandleFunc("GET /orders", orders)
	http.HandleFunc("GET /orders/{id}", order)
}
```

As found, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
```

As advised, in `openapi.yaml`:

```yaml
openapi: 3.1.0
info: { title: Shop, version: 1.0.0 }
paths:
  /orders:
    get: { responses: { '200': { description: The orders } } }
  /orders/{id}:
    get:
      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
      responses: { '200': { description: One order } }
```
