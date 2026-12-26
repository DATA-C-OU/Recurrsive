# `ai.no-llm-observability`

## TypeScript

As found, in `src/reply.ts`:

```ts
import OpenAI from 'openai';

const client = new OpenAI({ timeout: 30_000 });

export async function reply(question: string) {
  const answer = await client.chat.completions.create({
    model: process.env.REPLY_MODEL!, max_completion_tokens: 800,
    messages: [{ role: 'user', content: question }],
  });
  return answer.choices[0]!.message.content;
}
```

As advised:

```ts
import OpenAI from 'openai';

const client = new OpenAI({ timeout: 30_000 });

export async function reply(question: string) {
  const started = Date.now();
  const answer = await client.chat.completions.create({
    model: process.env.REPLY_MODEL!, max_completion_tokens: 800,
    messages: [{ role: 'user', content: question }],
  });
  console.log({ call: 'reply', ms: Date.now() - started, tokens: answer.usage?.total_tokens });
  return answer.choices[0]!.message.content;
}
```

## Python

As found, in `app/reply.py`:

```python
import os
from openai import OpenAI

client = OpenAI(timeout=30.0)


def reply(question: str):
    answer = client.chat.completions.create(
        model=os.environ["REPLY_MODEL"], max_completion_tokens=800,
        messages=[{"role": "user", "content": question}],
    )
    return answer.choices[0].message.content
```

As advised:

```python
import logging
import os
import time
from openai import OpenAI

client = OpenAI(timeout=30.0)
log = logging.getLogger(__name__)


def reply(question: str):
    started = time.monotonic()
    answer = client.chat.completions.create(
        model=os.environ["REPLY_MODEL"], max_completion_tokens=800,
        messages=[{"role": "user", "content": question}],
    )
    log.info("reply took %.1fs, %d tokens", time.monotonic() - started, answer.usage.total_tokens)
    return answer.choices[0].message.content
```
