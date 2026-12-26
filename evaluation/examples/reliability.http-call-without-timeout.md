# `reliability.http-call-without-timeout`

## TypeScript

As found, in `src/rates.ts`:

```ts
export async function rates() {
  const answer = await fetch('https://rates.example.com/today');
  if (!answer.ok) throw new Error(`the rates answered ${answer.status}`);
  return answer.json();
}
```

As advised:

```ts
export async function rates() {
  const answer = await fetch('https://rates.example.com/today', { signal: AbortSignal.timeout(5_000) });
  if (!answer.ok) throw new Error(`the rates answered ${answer.status}`);
  return answer.json();
}
```

## Python

As found, in `app/rates.py`:

```python
import requests


def rates():
    answer = requests.get("https://rates.example.com/today")
    answer.raise_for_status()
    return answer.json()
```

As advised:

```python
import requests


def rates():
    answer = requests.get("https://rates.example.com/today", timeout=5)
    answer.raise_for_status()
    return answer.json()
```

## Go

As found, in `rates.go`:

```go
package main

import "net/http"

func rates() (*http.Response, error) {
	return http.Get("https://rates.example.com/today")
}
```

As advised:

```go
package main

import (
	"net/http"
	"time"
)

var client = &http.Client{Timeout: 5 * time.Second}

func rates() (*http.Response, error) {
	return client.Get("https://rates.example.com/today")
}
```
