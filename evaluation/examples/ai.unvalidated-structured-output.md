# `ai.unvalidated-structured-output`

## TypeScript

As found, in `src/invoice.ts`:

```ts
import OpenAI from 'openai';

const client = new OpenAI({ timeout: 30_000 });

export async function readInvoice(text: string) {
  const answer = await client.chat.completions.create({
    model: process.env.INVOICE_MODEL!, max_completion_tokens: 500,
    messages: [{ role: 'user', content: `The invoice as JSON: ${text}` }],
  });
  return JSON.parse(answer.choices[0]!.message.content!);
}
```

As advised:

```ts
import OpenAI from 'openai';
import { z } from 'zod';

const client = new OpenAI({ timeout: 30_000 });
const Invoice = z.object({ number: z.string(), total: z.number() });

export async function readInvoice(text: string) {
  const answer = await client.chat.completions.create({
    model: process.env.INVOICE_MODEL!, max_completion_tokens: 500,
    messages: [{ role: 'user', content: `The invoice as JSON: ${text}` }],
  });
  return Invoice.parse(JSON.parse(answer.choices[0]!.message.content!));
}
```

## Python

As found, in `app/invoice.py`:

```python
import json
import os
from openai import OpenAI

client = OpenAI(timeout=30.0)


def read_invoice(text: str):
    answer = client.chat.completions.create(
        model=os.environ["INVOICE_MODEL"], max_completion_tokens=500,
        messages=[{"role": "user", "content": f"The invoice as JSON: {text}"}],
    )
    return json.loads(answer.choices[0].message.content)
```

As advised:

```python
import os
from openai import OpenAI
from pydantic import BaseModel

client = OpenAI(timeout=30.0)


class Invoice(BaseModel):
    number: str
    total: float


def read_invoice(text: str):
    answer = client.chat.completions.create(
        model=os.environ["INVOICE_MODEL"], max_completion_tokens=500,
        messages=[{"role": "user", "content": f"The invoice as JSON: {text}"}],
    )
    return Invoice.model_validate_json(answer.choices[0].message.content)
```
