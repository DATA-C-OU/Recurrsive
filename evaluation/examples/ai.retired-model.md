# `ai.retired-model`

## TypeScript

As found, in `src/translate.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({ timeout: 30_000 });

export const translate = (text: string) =>
  client.messages.create({
    model: 'claude-2.1', max_tokens: 500,
    messages: [{ role: 'user', content: `In French: ${text}` }],
  });
```

As advised:

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({ timeout: 30_000 });

export const translate = (text: string) =>
  client.messages.create({
    model: process.env.TRANSLATION_MODEL!, max_tokens: 500,
    messages: [{ role: 'user', content: `In French: ${text}` }],
  });
```

## Python

As found, in `app/translate.py`:

```python
from anthropic import Anthropic

client = Anthropic(timeout=30.0)


def translate(text: str):
    return client.messages.create(
        model="claude-2.1", max_tokens=500,
        messages=[{"role": "user", "content": f"In French: {text}"}],
    )
```

As advised:

```python
import os
from anthropic import Anthropic

client = Anthropic(timeout=30.0)


def translate(text: str):
    return client.messages.create(
        model=os.environ["TRANSLATION_MODEL"], max_tokens=500,
        messages=[{"role": "user", "content": f"In French: {text}"}],
    )
```
