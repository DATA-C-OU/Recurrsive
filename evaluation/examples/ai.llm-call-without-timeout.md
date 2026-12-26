# `ai.llm-call-without-timeout`

## TypeScript

As found, in `src/summarize.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

export async function summarize(text: string) {
  const answer = await client.messages.create({
    model: process.env.SUMMARY_MODEL!, max_tokens: 500,
    messages: [{ role: 'user', content: `Summarize: ${text}` }],
  });
  return { answer, used: answer.usage };
}
```

As advised:

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({ timeout: 30_000 });

export async function summarize(text: string) {
  const answer = await client.messages.create({
    model: process.env.SUMMARY_MODEL!, max_tokens: 500,
    messages: [{ role: 'user', content: `Summarize: ${text}` }],
  });
  return { answer, used: answer.usage };
}
```

## Python

As found, in `app/summarize.py`:

```python
import os
from anthropic import Anthropic

client = Anthropic()


def summarize(text: str):
    return client.messages.create(
        model=os.environ["SUMMARY_MODEL"], max_tokens=500,
        messages=[{"role": "user", "content": f"Summarize: {text}"}],
    )
```

As advised:

```python
import os
from anthropic import Anthropic

client = Anthropic(timeout=30.0)


def summarize(text: str):
    return client.messages.create(
        model=os.environ["SUMMARY_MODEL"], max_tokens=500,
        messages=[{"role": "user", "content": f"Summarize: {text}"}],
    )
```
