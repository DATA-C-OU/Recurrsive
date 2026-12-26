# `ai.llm-call-without-output-cap`

## TypeScript

As found, in `src/reply.ts`:

```ts
import OpenAI from 'openai';

const client = new OpenAI({ timeout: 30_000 });

export const reply = (question: string) =>
  client.chat.completions.create({
    model: process.env.REPLY_MODEL!,
    messages: [{ role: 'user', content: question }],
  });
```

As advised:

```ts
import OpenAI from 'openai';

const client = new OpenAI({ timeout: 30_000 });

export const reply = (question: string) =>
  client.chat.completions.create({
    model: process.env.REPLY_MODEL!,
    max_completion_tokens: 800,
    messages: [{ role: 'user', content: question }],
  });
```

## Python

As found, in `app/reply.py`:

```python
import os
from openai import OpenAI

client = OpenAI(timeout=30.0)


def reply(question: str):
    return client.chat.completions.create(
        model=os.environ["REPLY_MODEL"],
        messages=[{"role": "user", "content": question}],
    )
```

As advised:

```python
import os
from openai import OpenAI

client = OpenAI(timeout=30.0)


def reply(question: str):
    return client.chat.completions.create(
        model=os.environ["REPLY_MODEL"],
        max_completion_tokens=800,
        messages=[{"role": "user", "content": question}],
    )
```
