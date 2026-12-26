# `ai.llm-call-unhandled`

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

const client = new OpenAI({ timeout: 30_000, maxRetries: 3 });

export async function reply(question: string) {
  try {
    const answer = await client.chat.completions.create({
      model: process.env.REPLY_MODEL!, max_completion_tokens: 800,
      messages: [{ role: 'user', content: question }],
    });
    return answer.choices[0]!.message.content;
  } catch (error) {
    console.error('the reply could not be written', error);
    return 'The assistant cannot answer right now. Please try again in a minute.';
  }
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
from openai import APIError, OpenAI

client = OpenAI(timeout=30.0, max_retries=3)
log = logging.getLogger(__name__)


def reply(question: str):
    try:
        answer = client.chat.completions.create(
            model=os.environ["REPLY_MODEL"], max_completion_tokens=800,
            messages=[{"role": "user", "content": question}],
        )
    except APIError:
        log.exception("the reply could not be written")
        return "The assistant cannot answer right now. Please try again in a minute."
    return answer.choices[0].message.content
```
