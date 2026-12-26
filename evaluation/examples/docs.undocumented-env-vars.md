# `docs.undocumented-env-vars`

## TypeScript

As found, in `src/mail.ts`:

```ts
export const mailHost = process.env.SMTP_HOST ?? 'localhost';
export const mailFrom = process.env.MAIL_FROM;
```

As found, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
```

As advised, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
# The address mail comes from; without it no mail is sent
MAIL_FROM=shop@example.com
```

## Python

As found, in `app/mail.py`:

```python
import os

MAIL_HOST = os.environ.get("SMTP_HOST", "localhost")
MAIL_FROM = os.environ.get("MAIL_FROM")
```

As found, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
```

As advised, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
# The address mail comes from; without it no mail is sent
MAIL_FROM=shop@example.com
```

## Go

As found, in `mail.go`:

```go
package main

import "os"

var mailHost = os.Getenv("SMTP_HOST")
var mailFrom = os.Getenv("MAIL_FROM")
```

As found, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
```

As advised, in `.env.example`:

```ini
# The server mail goes out through
SMTP_HOST=smtp.example.com
# The address mail comes from; without it no mail is sent
MAIL_FROM=shop@example.com
```
