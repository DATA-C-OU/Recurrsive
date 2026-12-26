# `security.tls-verification-disabled`

## TypeScript

As found, in `src/ledger.ts`:

```ts
import https from 'node:https';

export const ledger = new https.Agent({ rejectUnauthorized: false });
```

As advised:

```ts
import { readFileSync } from 'node:fs';
import https from 'node:https';

export const ledger = new https.Agent({ ca: readFileSync('/etc/ssl/ledger-ca.pem') });
```

## Python

As found, in `app/ledger.py`:

```python
import requests


def entries():
    return requests.get("https://ledger.internal/entries", timeout=5, verify=False).json()
```

As advised:

```python
import requests


def entries():
    return requests.get("https://ledger.internal/entries", timeout=5, verify="/etc/ssl/ledger-ca.pem").json()
```

## Go

As found, in `ledger.go`:

```go
package main

import (
	"crypto/tls"
	"net/http"
	"time"
)

var ledger = &http.Client{
	Timeout:   5 * time.Second,
	Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}},
}
```

As advised:

```go
package main

import (
	"crypto/tls"
	"crypto/x509"
	"net/http"
	"time"
)

func ledger(ca []byte) *http.Client {
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(ca)
	return &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}},
	}
}
```
