# `security.request-chooses-server-url`

## TypeScript

As found, in `src/preview.ts`:

```ts
import express from 'express';

const app = express();

app.get('/preview', async (req, res) => {
  const page = await fetch(String(req.query.url), { signal: AbortSignal.timeout(5_000) });
  res.type('html').send(await page.text());
});
```

As advised:

```ts
import express from 'express';

const app = express();
const ALLOWED_HOSTS = new Set(['docs.example.com', 'blog.example.com']);

app.get('/preview', async (req, res) => {
  const url = new URL(String(req.query.url));
  if (!ALLOWED_HOSTS.has(url.hostname)) return res.status(400).send('Only our own sites can be previewed.');
  const page = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  res.type('html').send(await page.text());
});
```

## Python

As found, in `app/preview.py`:

```python
import httpx
from fastapi import FastAPI

app = FastAPI()


@app.get("/preview")
def preview(url: str):
    return httpx.get(url, timeout=5).text
```

As advised:

```python
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, HTTPException

app = FastAPI()
ALLOWED_HOSTS = {"docs.example.com", "blog.example.com"}


@app.get("/preview")
def preview(url: str):
    if urlparse(url).hostname not in ALLOWED_HOSTS:
        raise HTTPException(400, "Only our own sites can be previewed.")
    return httpx.get(url, timeout=5).text
```

## Go

As found, in `preview.go`:

```go
package main

import (
	"io"
	"net/http"
	"time"
)

var client = &http.Client{Timeout: 5 * time.Second}

func preview(w http.ResponseWriter, r *http.Request) {
	page, err := client.Get(r.URL.Query().Get("url"))
	if err != nil {
		http.Error(w, "the page could not be read", http.StatusBadGateway)
		return
	}
	defer page.Body.Close()
	io.Copy(w, page.Body)
}

func main() {
	http.HandleFunc("GET /preview", preview)
}
```

As advised:

```go
package main

import (
	"io"
	"net/http"
	"net/url"
	"time"
)

var client = &http.Client{Timeout: 5 * time.Second}
var allowedHosts = map[string]bool{"docs.example.com": true, "blog.example.com": true}

func preview(w http.ResponseWriter, r *http.Request) {
	target, err := url.Parse(r.URL.Query().Get("url"))
	if err != nil || !allowedHosts[target.Hostname()] {
		http.Error(w, "only our own sites can be previewed", http.StatusBadRequest)
		return
	}
	page, err := client.Get(target.String())
	if err != nil {
		http.Error(w, "the page could not be read", http.StatusBadGateway)
		return
	}
	defer page.Body.Close()
	io.Copy(w, page.Body)
}

func main() {
	http.HandleFunc("GET /preview", preview)
}
```
