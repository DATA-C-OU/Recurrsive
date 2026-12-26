# `ai.model-hardcoded-in-many-places`

## TypeScript

As found, in `src/title.ts`:

```ts
import { client } from './client.js';

export const title = (text: string) =>
  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 50, messages: [{ role: 'user', content: `A title for: ${text}` }] });
```

As found, in `src/tags.ts`:

```ts
import { client } from './client.js';

export const tags = (text: string) =>
  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 100, messages: [{ role: 'user', content: `Tags for: ${text}` }] });
```

As found, in `src/summary.ts`:

```ts
import { client } from './client.js';

export const summary = (text: string) =>
  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 500, messages: [{ role: 'user', content: `Summarize: ${text}` }] });
```

As advised, in `src/client.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk';

export const client = new Anthropic({ timeout: 30_000 });
/** The model short texts are written with. */
export const WRITER = process.env.WRITER_MODEL ?? 'claude-sonnet-5-6';
```

As advised, in `src/title.ts`:

```ts
import { client, WRITER } from './client.js';

export const title = (text: string) =>
  client.messages.create({ model: WRITER, max_tokens: 50, messages: [{ role: 'user', content: `A title for: ${text}` }] });
```

As advised, in `src/tags.ts`:

```ts
import { client, WRITER } from './client.js';

export const tags = (text: string) =>
  client.messages.create({ model: WRITER, max_tokens: 100, messages: [{ role: 'user', content: `Tags for: ${text}` }] });
```

As advised, in `src/summary.ts`:

```ts
import { client, WRITER } from './client.js';

export const summary = (text: string) =>
  client.messages.create({ model: WRITER, max_tokens: 500, messages: [{ role: 'user', content: `Summarize: ${text}` }] });
```

Beside it, `src/client.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk';

export const client = new Anthropic({ timeout: 30_000 });
```

## Python

As found, in `app/title.py`:

```python
from app.client import client


def title(text: str):
    return client.messages.create(model="claude-sonnet-5-6", max_tokens=50, messages=[{"role": "user", "content": f"A title for: {text}"}])
```

As found, in `app/tags.py`:

```python
from app.client import client


def tags(text: str):
    return client.messages.create(model="claude-sonnet-5-6", max_tokens=100, messages=[{"role": "user", "content": f"Tags for: {text}"}])
```

As found, in `app/summary.py`:

```python
from app.client import client


def summary(text: str):
    return client.messages.create(model="claude-sonnet-5-6", max_tokens=500, messages=[{"role": "user", "content": f"Summarize: {text}"}])
```

As advised, in `app/client.py`:

```python
import os
from anthropic import Anthropic

client = Anthropic(timeout=30.0)
# The model short texts are written with
WRITER = os.environ.get("WRITER_MODEL", "claude-sonnet-5-6")
```

As advised, in `app/title.py`:

```python
from app.client import WRITER, client


def title(text: str):
    return client.messages.create(model=WRITER, max_tokens=50, messages=[{"role": "user", "content": f"A title for: {text}"}])
```

As advised, in `app/tags.py`:

```python
from app.client import WRITER, client


def tags(text: str):
    return client.messages.create(model=WRITER, max_tokens=100, messages=[{"role": "user", "content": f"Tags for: {text}"}])
```

As advised, in `app/summary.py`:

```python
from app.client import WRITER, client


def summary(text: str):
    return client.messages.create(model=WRITER, max_tokens=500, messages=[{"role": "user", "content": f"Summarize: {text}"}])
```

Beside it, `app/client.py`:

```python
from anthropic import Anthropic

client = Anthropic(timeout=30.0)
```
