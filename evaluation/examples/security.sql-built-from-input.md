# `security.sql-built-from-input`

## TypeScript

As found, in `src/orders.ts`:

```ts
import express from 'express';
import { Pool } from 'pg';

const app = express();
const db = new Pool();

app.get('/orders', async (req, res) => {
  const { rows } = await db.query(`select id, total from orders where customer = '${req.query.customer}'`);
  res.json(rows);
});
```

As advised:

```ts
import express from 'express';
import { Pool } from 'pg';

const app = express();
const db = new Pool();

app.get('/orders', async (req, res) => {
  const { rows } = await db.query('select id, total from orders where customer = $1', [req.query.customer]);
  res.json(rows);
});
```

## Python

As found, in `app/orders.py`:

```python
import psycopg
from flask import Flask, request

app = Flask(__name__)
db = psycopg.connect()


@app.get("/orders")
def orders():
    rows = db.execute(f"select id, total from orders where customer = '{request.args['customer']}'")
    return list(rows)
```

As advised:

```python
import psycopg
from flask import Flask, request

app = Flask(__name__)
db = psycopg.connect()


@app.get("/orders")
def orders():
    rows = db.execute("select id, total from orders where customer = %s", (request.args["customer"],))
    return list(rows)
```

## Go

As found, in `orders.go`:

```go
package main

import (
	"database/sql"
	"net/http"
)

var db *sql.DB

func orders(w http.ResponseWriter, r *http.Request) {
	rows, err := db.QueryContext(r.Context(), "select id, total from orders where customer = '"+r.URL.Query().Get("customer")+"'")
	if err != nil {
		http.Error(w, "the orders could not be read", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	writeOrders(w, rows)
}

func main() {
	http.HandleFunc("GET /orders", orders)
}
```

As advised:

```go
package main

import (
	"database/sql"
	"net/http"
)

var db *sql.DB

func orders(w http.ResponseWriter, r *http.Request) {
	rows, err := db.QueryContext(r.Context(), "select id, total from orders where customer = $1", r.URL.Query().Get("customer"))
	if err != nil {
		http.Error(w, "the orders could not be read", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	writeOrders(w, rows)
}

func main() {
	http.HandleFunc("GET /orders", orders)
}
```
