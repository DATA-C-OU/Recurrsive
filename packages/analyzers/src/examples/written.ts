/**
 * What each rule finds and the same code done as it advises, as
 * evaluation/examples has them and scripts/examples.mjs checked them with the
 * rules themselves. Written by that script: change the examples, not this.
 */

import type { RuleExample } from '#core';

export const EXAMPLES: Readonly<Record<string, readonly RuleExample[]>> = {
  "ai.llm-call-unhandled": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/reply.ts",
          "change": " import OpenAI from 'openai';\n \n-const client = new OpenAI({ timeout: 30_000 });\n+const client = new OpenAI({ timeout: 30_000, maxRetries: 3 });\n \n export async function reply(question: string) {\n+  try {\n     const answer = await client.chat.completions.create({\n       model: process.env.REPLY_MODEL!, max_completion_tokens: 800,\n       messages: [{ role: 'user', content: question }],\n     });\n     return answer.choices[0]!.message.content;\n+  } catch (error) {\n+    console.error('the reply could not be written', error);\n+    return 'The assistant cannot answer right now. Please try again in a minute.';\n   }\n+}"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/reply.py",
          "change": "+import logging\n import os\n-from openai import OpenAI\n+from openai import APIError, OpenAI\n \n-client = OpenAI(timeout=30.0)\n+client = OpenAI(timeout=30.0, max_retries=3)\n+log = logging.getLogger(__name__)\n \n \n def reply(question: str):\n+    try:\n         answer = client.chat.completions.create(\n             model=os.environ[\"REPLY_MODEL\"], max_completion_tokens=800,\n             messages=[{\"role\": \"user\", \"content\": question}],\n         )\n+    except APIError:\n+        log.exception(\"the reply could not be written\")\n+        return \"The assistant cannot answer right now. Please try again in a minute.\"\n     return answer.choices[0].message.content"
        }
      ]
    }
  ],
  "ai.llm-call-without-output-cap": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/reply.ts",
          "change": " import OpenAI from 'openai';\n \n const client = new OpenAI({ timeout: 30_000 });\n \n export const reply = (question: string) =>\n   client.chat.completions.create({\n     model: process.env.REPLY_MODEL!,\n+    max_completion_tokens: 800,\n     messages: [{ role: 'user', content: question }],\n   });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/reply.py",
          "change": " import os\n from openai import OpenAI\n \n client = OpenAI(timeout=30.0)\n \n \n def reply(question: str):\n     return client.chat.completions.create(\n         model=os.environ[\"REPLY_MODEL\"],\n+        max_completion_tokens=800,\n         messages=[{\"role\": \"user\", \"content\": question}],\n     )"
        }
      ]
    }
  ],
  "ai.llm-call-without-timeout": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/summarize.ts",
          "change": " import Anthropic from '@anthropic-ai/sdk';\n \n-const client = new Anthropic();\n+const client = new Anthropic({ timeout: 30_000 });\n \n export async function summarize(text: string) {\n   const answer = await client.messages.create({\n     model: process.env.SUMMARY_MODEL!, max_tokens: 500,\n     messages: [{ role: 'user', content: `Summarize: ${text}` }],\n   });\n   return { answer, used: answer.usage };\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/summarize.py",
          "change": " import os\n from anthropic import Anthropic\n \n-client = Anthropic()\n+client = Anthropic(timeout=30.0)\n \n \n def summarize(text: str):\n     return client.messages.create(\n         model=os.environ[\"SUMMARY_MODEL\"], max_tokens=500,\n         messages=[{\"role\": \"user\", \"content\": f\"Summarize: {text}\"}],\n     )"
        }
      ]
    }
  ],
  "ai.model-hardcoded-in-many-places": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/title.ts",
          "change": "-import { client } from './client.js';\n-\n-export const title = (text: string) =>\n-  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 50, messages: [{ role: 'user', content: `A title for: ${text}` }] });\n+import { client, WRITER } from './client.js';\n+\n+export const title = (text: string) =>\n+  client.messages.create({ model: WRITER, max_tokens: 50, messages: [{ role: 'user', content: `A title for: ${text}` }] });"
        },
        {
          "file": "src/tags.ts",
          "change": "-import { client } from './client.js';\n-\n-export const tags = (text: string) =>\n-  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 100, messages: [{ role: 'user', content: `Tags for: ${text}` }] });\n+import { client, WRITER } from './client.js';\n+\n+export const tags = (text: string) =>\n+  client.messages.create({ model: WRITER, max_tokens: 100, messages: [{ role: 'user', content: `Tags for: ${text}` }] });"
        },
        {
          "file": "src/summary.ts",
          "change": "-import { client } from './client.js';\n-\n-export const summary = (text: string) =>\n-  client.messages.create({ model: 'claude-sonnet-5-6', max_tokens: 500, messages: [{ role: 'user', content: `Summarize: ${text}` }] });\n+import { client, WRITER } from './client.js';\n+\n+export const summary = (text: string) =>\n+  client.messages.create({ model: WRITER, max_tokens: 500, messages: [{ role: 'user', content: `Summarize: ${text}` }] });"
        },
        {
          "file": "src/client.ts",
          "change": "+import Anthropic from '@anthropic-ai/sdk';\n+\n+export const client = new Anthropic({ timeout: 30_000 });\n+/** The model short texts are written with. */\n+export const WRITER = process.env.WRITER_MODEL ?? 'claude-sonnet-5-6';"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/title.py",
          "change": "-from app.client import client\n-\n-\n-def title(text: str):\n-    return client.messages.create(model=\"claude-sonnet-5-6\", max_tokens=50, messages=[{\"role\": \"user\", \"content\": f\"A title for: {text}\"}])\n+from app.client import WRITER, client\n+\n+\n+def title(text: str):\n+    return client.messages.create(model=WRITER, max_tokens=50, messages=[{\"role\": \"user\", \"content\": f\"A title for: {text}\"}])"
        },
        {
          "file": "app/tags.py",
          "change": "-from app.client import client\n-\n-\n-def tags(text: str):\n-    return client.messages.create(model=\"claude-sonnet-5-6\", max_tokens=100, messages=[{\"role\": \"user\", \"content\": f\"Tags for: {text}\"}])\n+from app.client import WRITER, client\n+\n+\n+def tags(text: str):\n+    return client.messages.create(model=WRITER, max_tokens=100, messages=[{\"role\": \"user\", \"content\": f\"Tags for: {text}\"}])"
        },
        {
          "file": "app/summary.py",
          "change": "-from app.client import client\n-\n-\n-def summary(text: str):\n-    return client.messages.create(model=\"claude-sonnet-5-6\", max_tokens=500, messages=[{\"role\": \"user\", \"content\": f\"Summarize: {text}\"}])\n+from app.client import WRITER, client\n+\n+\n+def summary(text: str):\n+    return client.messages.create(model=WRITER, max_tokens=500, messages=[{\"role\": \"user\", \"content\": f\"Summarize: {text}\"}])"
        },
        {
          "file": "app/client.py",
          "change": "+import os\n+from anthropic import Anthropic\n+\n+client = Anthropic(timeout=30.0)\n+# The model short texts are written with\n+WRITER = os.environ.get(\"WRITER_MODEL\", \"claude-sonnet-5-6\")"
        }
      ]
    }
  ],
  "ai.no-llm-observability": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/reply.ts",
          "change": " import OpenAI from 'openai';\n \n const client = new OpenAI({ timeout: 30_000 });\n \n export async function reply(question: string) {\n+  const started = Date.now();\n   const answer = await client.chat.completions.create({\n     model: process.env.REPLY_MODEL!, max_completion_tokens: 800,\n     messages: [{ role: 'user', content: question }],\n   });\n+  console.log({ call: 'reply', ms: Date.now() - started, tokens: answer.usage?.total_tokens });\n   return answer.choices[0]!.message.content;\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/reply.py",
          "change": "+import logging\n import os\n+import time\n from openai import OpenAI\n \n client = OpenAI(timeout=30.0)\n+log = logging.getLogger(__name__)\n \n \n def reply(question: str):\n+    started = time.monotonic()\n     answer = client.chat.completions.create(\n         model=os.environ[\"REPLY_MODEL\"], max_completion_tokens=800,\n         messages=[{\"role\": \"user\", \"content\": question}],\n     )\n+    log.info(\"reply took %.1fs, %d tokens\", time.monotonic() - started, answer.usage.total_tokens)\n     return answer.choices[0].message.content"
        }
      ]
    }
  ],
  "ai.retired-model": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/translate.ts",
          "change": " import Anthropic from '@anthropic-ai/sdk';\n \n const client = new Anthropic({ timeout: 30_000 });\n \n export const translate = (text: string) =>\n   client.messages.create({\n-    model: 'claude-2.1', max_tokens: 500,\n+    model: process.env.TRANSLATION_MODEL!, max_tokens: 500,\n     messages: [{ role: 'user', content: `In French: ${text}` }],\n   });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/translate.py",
          "change": "+import os\n from anthropic import Anthropic\n \n client = Anthropic(timeout=30.0)\n \n \n def translate(text: str):\n     return client.messages.create(\n-        model=\"claude-2.1\", max_tokens=500,\n+        model=os.environ[\"TRANSLATION_MODEL\"], max_tokens=500,\n         messages=[{\"role\": \"user\", \"content\": f\"In French: {text}\"}],\n     )"
        }
      ]
    }
  ],
  "ai.unvalidated-structured-output": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/invoice.ts",
          "change": " import OpenAI from 'openai';\n+import { z } from 'zod';\n \n const client = new OpenAI({ timeout: 30_000 });\n+const Invoice = z.object({ number: z.string(), total: z.number() });\n \n export async function readInvoice(text: string) {\n   const answer = await client.chat.completions.create({\n     model: process.env.INVOICE_MODEL!, max_completion_tokens: 500,\n     messages: [{ role: 'user', content: `The invoice as JSON: ${text}` }],\n   });\n-  return JSON.parse(answer.choices[0]!.message.content!);\n+  return Invoice.parse(JSON.parse(answer.choices[0]!.message.content!));\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/invoice.py",
          "change": "-import json\n import os\n from openai import OpenAI\n+from pydantic import BaseModel\n \n client = OpenAI(timeout=30.0)\n \n \n+class Invoice(BaseModel):\n+    number: str\n+    total: float\n+\n+\n def read_invoice(text: str):\n     answer = client.chat.completions.create(\n         model=os.environ[\"INVOICE_MODEL\"], max_completion_tokens=500,\n         messages=[{\"role\": \"user\", \"content\": f\"The invoice as JSON: {text}\"}],\n     )\n-    return json.loads(answer.choices[0].message.content)\n+    return Invoice.model_validate_json(answer.choices[0].message.content)"
        }
      ]
    }
  ],
  "api.duplicate-route": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/server.ts",
          "change": " import express from 'express';\n \n const app = express();\n \n-app.get('/orders', (_req, res) => { res.json([]); });\n-app.get('/customers', (_req, res) => { res.json([]); });\n app.get('/orders', (_req, res) => { res.json({ orders: [], total: 0 }); });\n+app.get('/customers', (_req, res) => { res.json([]); });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/main.py",
          "change": " from flask import Flask\n \n app = Flask(__name__)\n \n \n @app.get(\"/orders\")\n def orders():\n-    return []\n-\n-\n-@app.get(\"/orders\")\n-def orders_with_total():\n     return {\"orders\": [], \"total\": 0}"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "main.go",
          "change": " package main\n \n import \"net/http\"\n \n-func orders(w http.ResponseWriter, _ *http.Request)          { w.Write([]byte(\"[]\")) }\n-func ordersWithTotal(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{\"orders\":[],\"total\":0}`)) }\n+func orders(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{\"orders\":[],\"total\":0}`)) }\n \n func main() {\n \thttp.HandleFunc(\"GET /orders\", orders)\n-\thttp.HandleFunc(\"GET /orders\", ordersWithTotal)\n }"
        }
      ]
    }
  ],
  "api.mutating-endpoint-without-validation": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/orders.ts",
          "change": " import express from 'express';\n+import { z } from 'zod';\n import { save } from './store.js';\n \n const app = express();\n app.use(express.json());\n \n+const Order = z.strictObject({ product: z.string(), quantity: z.number().int().positive() });\n+\n app.post('/orders', (req, res) => {\n-  save(req.body);\n+  const order = Order.safeParse(req.body);\n+  if (!order.success) return res.status(400).json({ error: order.error.issues });\n+  save(order.data);\n   res.status(201).end();\n });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/main.py",
          "change": "-from fastapi import FastAPI, Request\n-\n-from app.store import save\n-\n-app = FastAPI()\n-\n-\n-@app.post(\"/orders\", status_code=201)\n-async def add(request: Request):\n-    save(await request.json())\n+from fastapi import FastAPI\n+from pydantic import BaseModel, ConfigDict, PositiveInt\n+\n+from app.store import save\n+\n+app = FastAPI()\n+\n+\n+class Order(BaseModel):\n+    model_config = ConfigDict(extra=\"forbid\")\n+    product: str\n+    quantity: PositiveInt\n+\n+\n+@app.post(\"/orders\", status_code=201)\n+async def add(order: Order):\n+    save(order.model_dump())"
        }
      ]
    }
  ],
  "api.spec-drift": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/server.ts",
          "change": " import express from 'express';\n \n const app = express();\n \n app.get('/orders', (_req, res) => { res.json([]); });\n app.get('/orders/:id', (req, res) => { res.json({ id: req.params.id }); });"
        },
        {
          "file": "openapi.yaml",
          "change": " openapi: 3.1.0\n info: { title: Shop, version: 1.0.0 }\n paths:\n   /orders:\n     get: { responses: { '200': { description: The orders } } }\n+  /orders/{id}:\n+    get:\n+      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]\n+      responses: { '200': { description: One order } }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/main.py",
          "change": " from flask import Flask\n \n app = Flask(__name__)\n \n \n @app.get(\"/orders\")\n def orders():\n     return []\n \n \n @app.get(\"/orders/<id>\")\n def order(id: str):\n     return {\"id\": id}"
        },
        {
          "file": "openapi.yaml",
          "change": " openapi: 3.1.0\n info: { title: Shop, version: 1.0.0 }\n paths:\n   /orders:\n     get: { responses: { '200': { description: The orders } } }\n+  /orders/{id}:\n+    get:\n+      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]\n+      responses: { '200': { description: One order } }"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "main.go",
          "change": " package main\n \n import \"net/http\"\n \n func orders(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(\"[]\")) }\n func order(w http.ResponseWriter, r *http.Request)  { w.Write([]byte(r.PathValue(\"id\"))) }\n \n func main() {\n \thttp.HandleFunc(\"GET /orders\", orders)\n \thttp.HandleFunc(\"GET /orders/{id}\", order)\n }"
        },
        {
          "file": "openapi.yaml",
          "change": " openapi: 3.1.0\n info: { title: Shop, version: 1.0.0 }\n paths:\n   /orders:\n     get: { responses: { '200': { description: The orders } } }\n+  /orders/{id}:\n+    get:\n+      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]\n+      responses: { '200': { description: One order } }"
        }
      ]
    }
  ],
  "architecture.change-coupling": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/server/statuses.ts",
          "change": " /** The statuses an order may have: keep the list of the client the same. */\n export const STATUSES = ['new', 'paid', 'sent', 'returned'];"
        },
        {
          "file": "src/client/filters.ts",
          "change": "-export const FILTERS = ['new', 'paid', 'sent', 'returned'].map((status) => ({ status, label: status.toUpperCase() }));\n+import { STATUSES } from '../server/statuses.js';\n+\n+export const FILTERS = STATUSES.map((status) => ({ status, label: status.toUpperCase() }));"
        }
      ],
      "history": "Ana, 7 commits, the last 4 days ago: feat: another status\n  src/server/statuses.ts\n  src/client/filters.ts"
    }
  ],
  "architecture.complex-function": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/shipping.ts",
          "change": "-export interface Order {\n-  items: Array<{ weight: number; fragile: boolean; gift: boolean }>;\n-  country: string; express: boolean; member: boolean;\n-  coupon?: { kind: string; amount: number };\n-}\n-\n-export function shipping(order: Order): number {\n-  let price = 0;\n-  if (order.items.length > 0) {\n-    for (const item of order.items) {\n-      if (item.weight > 20) {\n-        if (order.country === 'SE' || order.country === 'NO') {\n-          price += item.fragile ? 40 : 30;\n-        } else if (order.express) {\n-          price += item.fragile ? 60 : 50;\n-        } else {\n-          price += 25;\n-        }\n-      } else if (item.weight > 5) {\n-        if (order.express) {\n-          price += order.country === 'SE' ? 12 : 18;\n-        } else {\n-          price += 9;\n-        }\n-      } else {\n-        price += order.express ? 7 : 4;\n-      }\n-      if (item.gift) {\n-        if (order.member) {\n-          price += 1;\n-        } else {\n-          price += 3;\n-        }\n-      }\n-    }\n-    if (order.member && price > 50) {\n-      price = price * 0.9;\n-    } else if (order.coupon) {\n-      if (order.coupon.kind === 'free') {\n-        price = 0;\n-      } else {\n-        price -= order.coupon.amount;\n-      }\n-    }\n-    if (price < 0) {\n-      price = 0;\n-    }\n-  }\n-  return price;\n-}\n+interface Item { weight: number; fragile: boolean; gift: boolean }\n+export interface Order {\n+  items: Item[];\n+  country: string; express: boolean; member: boolean;\n+  coupon?: { kind: string; amount: number };\n+}\n+\n+const NORDIC = new Set(['SE', 'NO']);\n+\n+/** What one item costs to send, by its weight. */\n+function heavy(item: Item, order: Order): number {\n+  if (NORDIC.has(order.country)) return item.fragile ? 40 : 30;\n+  if (order.express) return item.fragile ? 60 : 50;\n+  return 25;\n+}\n+\n+function medium(order: Order): number {\n+  if (!order.express) return 9;\n+  return order.country === 'SE' ? 12 : 18;\n+}\n+\n+function itemPrice(item: Item, order: Order): number {\n+  const wrapping = item.gift ? (order.member ? 1 : 3) : 0;\n+  if (item.weight > 20) return heavy(item, order) + wrapping;\n+  if (item.weight > 5) return medium(order) + wrapping;\n+  return (order.express ? 7 : 4) + wrapping;\n+}\n+\n+function discounted(price: number, order: Order): number {\n+  if (order.member && price > 50) return price * 0.9;\n+  if (!order.coupon) return price;\n+  return order.coupon.kind === 'free' ? 0 : price - order.coupon.amount;\n+}\n+\n+export function shipping(order: Order): number {\n+  const price = order.items.reduce((sum, item) => sum + itemPrice(item, order), 0);\n+  return Math.max(0, discounted(price, order));\n+}"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/shipping.py",
          "change": "-def shipping(order: dict) -> float:\n-    price = 0.0\n-    if order[\"items\"]:\n-        for item in order[\"items\"]:\n-            if item[\"weight\"] > 20:\n-                if order[\"country\"] == \"SE\" or order[\"country\"] == \"NO\":\n-                    if item[\"fragile\"]:\n-                        price += 40\n-                    else:\n-                        price += 30\n-                elif order[\"express\"]:\n-                    price += 50\n-                else:\n-                    price += 25\n-            elif item[\"weight\"] > 5:\n-                if order[\"express\"]:\n-                    if order[\"country\"] == \"SE\":\n-                        price += 12\n-                    else:\n-                        price += 18\n-                else:\n-                    price += 9\n-            else:\n-                if order[\"express\"]:\n-                    price += 7\n-                else:\n-                    price += 4\n-            if item[\"gift\"]:\n-                if order[\"member\"]:\n-                    price += 1\n-                else:\n-                    price += 3\n-        if order[\"member\"] and price > 50:\n-            price = price * 0.9\n-        elif order[\"coupon\"]:\n-            if order[\"coupon\"][\"kind\"] == \"free\":\n-                price = 0\n-            else:\n-                price -= order[\"coupon\"][\"amount\"]\n-        if price < 0:\n-            price = 0\n-    return price\n+NORDIC = {\"SE\", \"NO\"}\n+\n+\n+def heavy(item: dict, order: dict) -> float:\n+    if order[\"country\"] in NORDIC:\n+        return 40 if item[\"fragile\"] else 30\n+    return 50 if order[\"express\"] else 25\n+\n+\n+def medium(order: dict) -> float:\n+    if not order[\"express\"]:\n+        return 9\n+    return 12 if order[\"country\"] == \"SE\" else 18\n+\n+\n+def wrapping(item: dict, order: dict) -> float:\n+    if not item[\"gift\"]:\n+        return 0\n+    return 1 if order[\"member\"] else 3\n+\n+\n+def item_price(item: dict, order: dict) -> float:\n+    if item[\"weight\"] > 20:\n+        return heavy(item, order) + wrapping(item, order)\n+    if item[\"weight\"] > 5:\n+        return medium(order) + wrapping(item, order)\n+    return (7 if order[\"express\"] else 4) + wrapping(item, order)\n+\n+\n+def discounted(price: float, order: dict) -> float:\n+    if order[\"member\"] and price > 50:\n+        return price * 0.9\n+    if not order[\"coupon\"]:\n+        return price\n+    return 0 if order[\"coupon\"][\"kind\"] == \"free\" else price - order[\"coupon\"][\"amount\"]\n+\n+\n+def shipping(order: dict) -> float:\n+    price = sum(item_price(item, order) for item in order[\"items\"])\n+    return max(0, discounted(price, order))"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "shipping.go",
          "change": " package main\n \n type Item struct {\n \tWeight        int\n \tFragile, Gift bool\n }\n \n type Order struct {\n \tItems           []Item\n \tCountry         string\n \tExpress, Member bool\n \tDiscount        int\n }\n \n func shipping(order Order) int {\n-\tprice := 0\n-\tif len(order.Items) > 0 {\n+\tprice := -order.Discount\n \tfor _, item := range order.Items {\n-\t\t\tif item.Weight > 20 {\n-\t\t\t\tif order.Country == \"SE\" || order.Country == \"NO\" {\n-\t\t\t\t\tif item.Fragile {\n-\t\t\t\t\t\tprice += 40\n-\t\t\t\t\t} else {\n-\t\t\t\t\t\tprice += 30\n-\t\t\t\t\t}\n-\t\t\t\t} else if order.Express {\n-\t\t\t\t\tprice += 50\n-\t\t\t\t} else {\n-\t\t\t\t\tprice += 25\n-\t\t\t\t}\n-\t\t\t} else if item.Weight > 5 {\n-\t\t\t\tif order.Express {\n-\t\t\t\t\tif order.Country == \"SE\" {\n-\t\t\t\t\t\tprice += 12\n-\t\t\t\t\t} else {\n-\t\t\t\t\t\tprice += 18\n-\t\t\t\t\t}\n-\t\t\t\t} else {\n-\t\t\t\t\tprice += 9\n+\t\tprice += itemPrice(item, order) + wrapping(item, order)\n \t}\n-\t\t\t} else {\n-\t\t\t\tif order.Express {\n-\t\t\t\t\tprice += 7\n-\t\t\t\t} else {\n-\t\t\t\t\tprice += 4\n+\treturn max(price, 0)\n }\n+\n+func itemPrice(item Item, order Order) int {\n+\tswitch {\n+\tcase item.Weight > 20:\n+\t\treturn heavy(item, order)\n+\tcase item.Weight > 5:\n+\t\treturn medium(order)\n+\tcase order.Express:\n+\t\treturn 7\n \t}\n-\t\t\tif item.Gift {\n-\t\t\t\tif order.Member {\n-\t\t\t\t\tprice++\n-\t\t\t\t} else {\n-\t\t\t\t\tprice += 3\n+\treturn 4\n }\n+\n+func heavy(item Item, order Order) int {\n+\tnordic := order.Country == \"SE\" || order.Country == \"NO\"\n+\tswitch {\n+\tcase nordic && item.Fragile:\n+\t\treturn 40\n+\tcase nordic:\n+\t\treturn 30\n+\tcase order.Express:\n+\t\treturn 50\n \t}\n+\treturn 25\n }\n-\t\tif order.Discount > 0 {\n-\t\t\tprice -= order.Discount\n+\n+func medium(order Order) int {\n+\tswitch {\n+\tcase !order.Express:\n+\t\treturn 9\n+\tcase order.Country == \"SE\":\n+\t\treturn 12\n \t}\n-\t\tif price < 0 {\n-\t\t\tprice = 0\n+\treturn 18\n }\n+\n+func wrapping(item Item, order Order) int {\n+\tswitch {\n+\tcase !item.Gift:\n+\t\treturn 0\n+\tcase order.Member:\n+\t\treturn 1\n \t}\n-\treturn price\n+\treturn 3\n }"
        }
      ]
    }
  ],
  "architecture.copied-function": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/orders.ts",
          "change": "-function pageOf(url: URL): { from: number; size: number } {\n-  const size = Number(url.searchParams.get('size') ?? 20);\n-  const page = Number(url.searchParams.get('page') ?? 1);\n-  if (!Number.isInteger(size) || size < 1 || size > 100) {\n-    throw new RangeError('size is a whole number from 1 to 100');\n-  }\n-  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');\n-  return { from: (page - 1) * size, size };\n-}\n+import { pageOf } from './paging.js';\n \n export const listOrders = (url: URL, all: string[]) => all.slice(pageOf(url).from, pageOf(url).from + pageOf(url).size);"
        },
        {
          "file": "src/customers.ts",
          "change": "-function paging(url: URL): { from: number; size: number } {\n-  const size = Number(url.searchParams.get('size') ?? 20);\n-  const page = Number(url.searchParams.get('page') ?? 1);\n-  if (!Number.isInteger(size) || size < 1 || size > 100) {\n-    throw new RangeError('size is a whole number from 1 to 100');\n-  }\n-  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');\n-  return { from: (page - 1) * size, size };\n-}\n-\n-export const listCustomers = (url: URL, all: string[]) => all.slice(paging(url).from).slice(0, paging(url).size);\n+import { pageOf } from './paging.js';\n+\n+export const listCustomers = (url: URL, all: string[]) => all.slice(pageOf(url).from).slice(0, pageOf(url).size);"
        },
        {
          "file": "src/paging.ts",
          "change": "+export function pageOf(url: URL): { from: number; size: number } {\n+  const size = Number(url.searchParams.get('size') ?? 20);\n+  const page = Number(url.searchParams.get('page') ?? 1);\n+  if (!Number.isInteger(size) || size < 1 || size > 100) {\n+    throw new RangeError('size is a whole number from 1 to 100');\n+  }\n+  if (!Number.isInteger(page) || page < 1) throw new RangeError('page is a whole number, from 1');\n+  return { from: (page - 1) * size, size };\n+}"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/orders.py",
          "change": "-def page_of(args: dict) -> tuple[int, int]:\n-    size = int(args.get(\"size\", 20))\n-    page = int(args.get(\"page\", 1))\n-    if not 1 <= size <= 100:\n-        raise ValueError(\"size is a whole number from 1 to 100\")\n-    if page * size > 10_000:\n-        raise ValueError(f\"page {page} of {size} is past the 10,000 that can be listed\")\n-    return (page - 1) * size, size\n+from app.paging import page_of\n \n \n def list_orders(args: dict, orders: list) -> list:\n     start, size = page_of(args)\n     return orders[start:start + size]"
        },
        {
          "file": "app/customers.py",
          "change": "-def paging(args: dict) -> tuple[int, int]:\n-    size = int(args.get(\"size\", 20))\n-    page = int(args.get(\"page\", 1))\n-    if not 1 <= size <= 100:\n-        raise ValueError(\"size is a whole number from 1 to 100\")\n-    if page * size > 10_000:\n-        raise ValueError(f\"page {page} of {size} is past the 10,000 that can be listed\")\n-    return (page - 1) * size, size\n+from app.paging import page_of\n \n \n def list_customers(args: dict, customers: list) -> dict:\n-    start, size = paging(args)\n+    start, size = page_of(args)\n     return {\"customers\": customers[start:start + size], \"total\": len(customers)}"
        },
        {
          "file": "app/paging.py",
          "change": "+def page_of(args: dict) -> tuple[int, int]:\n+    size = int(args.get(\"size\", 20))\n+    page = int(args.get(\"page\", 1))\n+    if not 1 <= size <= 100:\n+        raise ValueError(\"size is a whole number from 1 to 100\")\n+    if page * size > 10_000:\n+        raise ValueError(f\"page {page} of {size} is past the 10,000 that can be listed\")\n+    return (page - 1) * size, size"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "orders/list.go",
          "change": " package orders\n \n import (\n \t\"net/url\"\n-\t\"strconv\"\n-)\n \n-func pageOf(q url.Values) (from, size int) {\n-\tsize, err := strconv.Atoi(q.Get(\"size\"))\n-\tif err != nil || size < 1 || size > 100 {\n-\t\tsize = 20\n-\t}\n-\tpage, err := strconv.Atoi(q.Get(\"page\"))\n-\tif err != nil || page < 1 {\n-\t\tpage = 1\n-\t}\n-\treturn (page - 1) * size, size\n-}\n+\t\"example.com/shop/paging\"\n+)\n \n func List(q url.Values, all []string) []string {\n-\tfrom, size := pageOf(q)\n+\tfrom, size := paging.Of(q)\n \treturn all[from : from+size]\n }"
        },
        {
          "file": "customers/list.go",
          "change": " package customers\n \n import (\n \t\"net/url\"\n-\t\"strconv\"\n-)\n \n-func paging(q url.Values) (from, size int) {\n-\tsize, err := strconv.Atoi(q.Get(\"size\"))\n-\tif err != nil || size < 1 || size > 100 {\n-\t\tsize = 20\n-\t}\n-\tpage, err := strconv.Atoi(q.Get(\"page\"))\n-\tif err != nil || page < 1 {\n-\t\tpage = 1\n-\t}\n-\treturn (page - 1) * size, size\n-}\n+\t\"example.com/shop/paging\"\n+)\n \n func List(q url.Values, all []string) (shown []string, total int) {\n-\tfrom, size := paging(q)\n+\tfrom, size := paging.Of(q)\n \treturn all[from : from+size], len(all)\n }"
        },
        {
          "file": "paging/paging.go",
          "change": "+package paging\n+\n+import (\n+\t\"net/url\"\n+\t\"strconv\"\n+)\n+\n+func Of(q url.Values) (from, size int) {\n+\tsize, err := strconv.Atoi(q.Get(\"size\"))\n+\tif err != nil || size < 1 || size > 100 {\n+\t\tsize = 20\n+\t}\n+\tpage, err := strconv.Atoi(q.Get(\"page\"))\n+\tif err != nil || page < 1 {\n+\t\tpage = 1\n+\t}\n+\treturn (page - 1) * size, size\n+}"
        }
      ]
    }
  ],
  "architecture.hotspot": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/shipping.ts",
          "change": "-export interface Order {\n-  items: Array<{ weight: number; fragile: boolean; gift: boolean }>;\n-  country: string; express: boolean; member: boolean;\n-  coupon?: { kind: string; amount: number };\n-}\n-\n-export function shipping(order: Order): number {\n-  let price = 0;\n-  if (order.items.length > 0) {\n-    for (const item of order.items) {\n-      if (item.weight > 20) {\n-        if (order.country === 'SE' || order.country === 'NO') {\n-          price += item.fragile ? 40 : 30;\n-        } else if (order.express) {\n-          price += item.fragile ? 60 : 50;\n-        } else {\n-          price += 25;\n-        }\n-      } else if (item.weight > 5) {\n-        if (order.express) {\n-          price += order.country === 'SE' ? 12 : 18;\n-        } else {\n-          price += 9;\n-        }\n-      } else {\n-        price += order.express ? 7 : 4;\n-      }\n-      if (item.gift) {\n-        if (order.member) {\n-          price += 1;\n-        } else {\n-          price += 3;\n-        }\n-      }\n-    }\n-    if (order.member && price > 50) {\n-      price = price * 0.9;\n-    } else if (order.coupon) {\n-      if (order.coupon.kind === 'free') {\n-        price = 0;\n-      } else {\n-        price -= order.coupon.amount;\n-      }\n-    }\n-    if (price < 0) {\n-      price = 0;\n-    }\n-  }\n-  return price;\n-}\n+interface Item { weight: number; fragile: boolean; gift: boolean }\n+export interface Order {\n+  items: Item[];\n+  country: string; express: boolean; member: boolean;\n+  coupon?: { kind: string; amount: number };\n+}\n+\n+const NORDIC = new Set(['SE', 'NO']);\n+\n+/** What one item costs to send, by its weight. */\n+function heavy(item: Item, order: Order): number {\n+  if (NORDIC.has(order.country)) return item.fragile ? 40 : 30;\n+  if (order.express) return item.fragile ? 60 : 50;\n+  return 25;\n+}\n+\n+function medium(order: Order): number {\n+  if (!order.express) return 9;\n+  return order.country === 'SE' ? 12 : 18;\n+}\n+\n+function itemPrice(item: Item, order: Order): number {\n+  const wrapping = item.gift ? (order.member ? 1 : 3) : 0;\n+  if (item.weight > 20) return heavy(item, order) + wrapping;\n+  if (item.weight > 5) return medium(order) + wrapping;\n+  return (order.express ? 7 : 4) + wrapping;\n+}\n+\n+function discounted(price: number, order: Order): number {\n+  if (order.member && price > 50) return price * 0.9;\n+  if (!order.coupon) return price;\n+  return order.coupon.kind === 'free' ? 0 : price - order.coupon.amount;\n+}\n+\n+export function shipping(order: Order): number {\n+  const price = order.items.reduce((sum, item) => sum + itemPrice(item, order), 0);\n+  return Math.max(0, discounted(price, order));\n+}"
        }
      ],
      "history": "Ana, 9 commits, the last 6 days ago: feat: another price\n  src/shipping.ts\nBen, 1 commit, the last 20 days ago: feat: the catalog\n  src/catalog/page-{1..12}.ts"
    }
  ],
  "architecture.import-cycle": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/order.ts",
          "change": " import { customerName } from './customer.js';\n \n export interface Order { id: string; customer: string }\n export const title = (order: Order): string => `${order.id} for ${customerName(order.customer)}`;"
        },
        {
          "file": "src/customer.ts",
          "change": "-import { title, type Order } from './order.js';\n-\n export const customerName = (id: string): string => id.toUpperCase();\n-export const lastOrder = (orders: Order[]): string => title(orders[orders.length - 1]!);"
        },
        {
          "file": "src/last-order.ts",
          "change": "+import { title, type Order } from './order.js';\n+\n+export const lastOrder = (orders: Order[]): string => title(orders[orders.length - 1]!);"
        },
        {
          "file": "src/index.ts",
          "change": "+export { lastOrder } from './last-order.js';"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/order.py",
          "change": " from app.customer import customer_name\n \n \n def title(order: dict) -> str:\n     return f\"{order['id']} for {customer_name(order['customer'])}\""
        },
        {
          "file": "app/customer.py",
          "change": "-from app.order import title\n-\n-\n def customer_name(id: str) -> str:\n     return id.upper()\n-\n-\n-def last_order(orders: list[dict]) -> str:\n-    return title(orders[-1])"
        },
        {
          "file": "app/last_order.py",
          "change": "+from app.order import title\n+\n+\n+def last_order(orders: list[dict]) -> str:\n+    return title(orders[-1])"
        }
      ]
    }
  ],
  "architecture.knowledge-concentration": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/shipping.ts",
          "change": " export interface Order {\n   items: Array<{ weight: number; fragile: boolean; gift: boolean }>;\n   country: string; express: boolean; member: boolean;\n   coupon?: { kind: string; amount: number };\n }\n \n export function shipping(order: Order): number {\n   let price = 0;\n   if (order.items.length > 0) {\n     for (const item of order.items) {\n       if (item.weight > 20) {\n         if (order.country === 'SE' || order.country === 'NO') {\n           price += item.fragile ? 40 : 30;\n         } else if (order.express) {\n           price += item.fragile ? 60 : 50;\n         } else {\n           price += 25;\n         }\n       } else if (item.weight > 5) {\n         if (order.express) {\n           price += order.country === 'SE' ? 12 : 18;\n         } else {\n           price += 9;\n         }\n       } else {\n         price += order.express ? 7 : 4;\n       }\n       if (item.gift) {\n         if (order.member) {\n           price += 1;\n         } else {\n           price += 3;\n         }\n       }\n     }\n     if (order.member && price > 50) {\n       price = price * 0.9;\n     } else if (order.coupon) {\n       if (order.coupon.kind === 'free') {\n         price = 0;\n       } else {\n         price -= order.coupon.amount;\n       }\n     }\n     if (price < 0) {\n       price = 0;\n     }\n   }\n   return price;\n }"
        }
      ],
      "history": "Ana, 14 commits, the last 3 days ago: feat: another price\n  src/shipping.ts\nBen, 11 commits, the last 4 days ago: feat: the catalog\n  src/catalog.ts\nCai, 11 commits, the last 5 days ago: feat: the basket\n  src/basket.ts",
      "later": "60 days later\nBen, 4 commits, the last 1 day ago: feat: prices by region, reviewed by Ana\n  src/shipping.ts"
    }
  ],
  "architecture.oversized-module": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/shop.ts",
          "change": "-export const prices = new Map<string, number>();\n-export const customers = new Map<string, string>();\n-export const orders: string[] = [];\n-// … 1,600 lines more\n+export { prices } from './shop/prices.js';\n+export { customers } from './shop/customers.js';\n+export { orders } from './shop/orders.js';"
        },
        {
          "file": "src/shop/prices.ts",
          "change": "+export const prices = new Map<string, number>();\n+// … 600 lines more"
        },
        {
          "file": "src/shop/customers.ts",
          "change": "+export const customers = new Map<string, string>();\n+// … 500 lines more"
        },
        {
          "file": "src/shop/orders.ts",
          "change": "+export const orders: string[] = [];\n+// … 500 lines more"
        }
      ]
    }
  ],
  "architecture.unused-export": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/money.ts",
          "change": " export const euros = (cents: number): string => `${(cents / 100).toFixed(2)} €`;\n-\n-export function dollars(cents: number): string {\n-  return `$${(cents / 100).toFixed(2)}`;\n-}"
        }
      ]
    }
  ],
  "data.destructive-migration": [
    {
      "language": "SQL",
      "files": [
        {
          "file": "migrations/0007_names.sql",
          "change": "+-- The code reads full_name from this release on; the two old columns go in a later one\n alter table customers add column full_name text;\n update customers set full_name = first_name || ' ' || last_name;\n-alter table customers drop column first_name, drop column last_name;"
        }
      ]
    }
  ],
  "data.failed-read-saved-over": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/settings.ts",
          "change": "-import { readFile, writeFile } from 'node:fs/promises';\n+import { readFile, rename, writeFile } from 'node:fs/promises';\n \n const FILE = 'data/settings.json';\n \n async function load(): Promise<Record<string, string>> {\n   try {\n     return JSON.parse(await readFile(FILE, 'utf8'));\n-  } catch {\n-    return {};\n+  } catch (error) {\n+    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};\n+    throw error;\n   }\n }\n \n export async function save(name: string, value: string) {\n   const settings = await load();\n   settings[name] = value;\n-  await writeFile(FILE, JSON.stringify(settings));\n+  await writeFile(`${FILE}.new`, JSON.stringify(settings));\n+  await rename(`${FILE}.new`, FILE);\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/settings.py",
          "change": " import json\n+import os\n \n FILE = \"data/settings.json\"\n \n \n def load() -> dict:\n     try:\n         with open(FILE) as f:\n             return json.load(f)\n-    except Exception:\n+    except FileNotFoundError:\n         return {}\n \n \n def save(name: str, value: str) -> None:\n     settings = load()\n     settings[name] = value\n-    with open(FILE, \"w\") as f:\n+    with open(f\"{FILE}.new\", \"w\") as f:\n         json.dump(settings, f)\n+    os.replace(f\"{FILE}.new\", FILE)"
        }
      ]
    }
  ],
  "data.object-reconstruction-drops-fields": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/project.ts",
          "change": " export interface Project {\n   id: string; name: string; owner: string; language: string; updatedAt: string;\n   archived?: boolean;\n }\n \n export function withLanguage(project: Project, language: string): Project {\n-  return {\n-    id: project.id,\n-    name: project.name,\n-    owner: project.owner,\n-    language,\n-    updatedAt: new Date().toISOString(),\n-  };\n+  return { ...project, language, updatedAt: new Date().toISOString() };\n }"
        }
      ]
    }
  ],
  "dependency.known-vulnerability": [
    {
      "language": "npm",
      "files": [
        {
          "file": "package-lock.json",
          "change": " {\n   \"name\": \"shop\", \"version\": \"1.0.0\", \"lockfileVersion\": 3,\n   \"packages\": {\n     \"\": { \"name\": \"shop\", \"version\": \"1.0.0\", \"dependencies\": { \"lodash\": \"^4.17.20\" } },\n-    \"node_modules/lodash\": { \"version\": \"4.17.20\" }\n+    \"node_modules/lodash\": { \"version\": \"4.17.21\" }\n   }\n }"
        }
      ]
    }
  ],
  "dependency.missing-lockfile": [
    {
      "language": "npm",
      "files": [
        {
          "file": "package.json",
          "change": " { \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"dependencies\": { \"express\": \"^5.2.0\" } }"
        },
        {
          "file": "package-lock.json",
          "change": "+{\n+  \"name\": \"shop\", \"version\": \"1.0.0\", \"lockfileVersion\": 3,\n+  \"packages\": {\n+    \"\": { \"name\": \"shop\", \"version\": \"1.0.0\", \"dependencies\": { \"express\": \"^5.2.0\" } },\n+    \"node_modules/express\": { \"version\": \"5.2.0\" }\n+  }\n+}"
        }
      ]
    }
  ],
  "dependency.undeclared-import": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "package.json",
          "change": "-{ \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"type\": \"module\", \"dependencies\": { \"express\": \"5.2.0\" } }\n+{ \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"type\": \"module\", \"dependencies\": { \"cookie\": \"1.1.1\", \"express\": \"5.2.0\" } }"
        },
        {
          "file": "src/session.ts",
          "change": " // cookie is there only because express needs it\n import { parse } from 'cookie';\n import express from 'express';\n \n export const app = express();\n export const session = (header: string) => parse(header)['session'];"
        }
      ]
    }
  ],
  "dependency.unused-runtime-dependency": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "package.json",
          "change": "-{ \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"type\": \"module\", \"dependencies\": { \"express\": \"5.2.0\", \"moment\": \"2.30.1\" } }\n+{ \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"type\": \"module\", \"dependencies\": { \"express\": \"5.2.0\" } }"
        }
      ]
    }
  ],
  "dependency.version-drift": [
    {
      "language": "npm",
      "files": [
        {
          "file": "apps/web/package.json",
          "change": "-{ \"name\": \"web\", \"version\": \"1.0.0\", \"private\": true, \"dependencies\": { \"@shop/orders\": \"*\", \"zod\": \"^3.25.0\" } }\n+{ \"name\": \"web\", \"version\": \"1.0.0\", \"private\": true, \"dependencies\": { \"@shop/orders\": \"*\", \"zod\": \"^4.1.0\" } }"
        },
        {
          "file": "packages/orders/package.json",
          "change": " { \"name\": \"@shop/orders\", \"version\": \"1.0.0\", \"private\": true, \"dependencies\": { \"zod\": \"^4.1.0\" } }"
        }
      ]
    }
  ],
  "devex.ci-skips-tests": [
    {
      "language": "GitHub Actions",
      "files": [
        {
          "file": ".github/workflows/ci.yml",
          "change": " name: CI\n on: pull_request\n jobs:\n   build:\n     runs-on: ubuntu-latest\n     steps:\n       - uses: actions/checkout@v5\n       - run: npm ci\n       - run: npm run build\n+      - run: npm test"
        }
      ]
    }
  ],
  "devex.no-ci": [
    {
      "language": "Any project",
      "files": [
        {
          "file": "package.json",
          "change": " { \"name\": \"shop\", \"version\": \"1.0.0\", \"private\": true, \"scripts\": { \"test\": \"vitest run\" } }"
        },
        {
          "file": ".github/workflows/ci.yml",
          "change": "+name: CI\n+on: pull_request\n+jobs:\n+  test:\n+    runs-on: ubuntu-latest\n+    steps:\n+      - uses: actions/checkout@v5\n+      - uses: actions/setup-node@v5\n+        with: { node-version: 22, cache: npm }\n+      - run: npm ci\n+      - run: npm test"
        }
      ]
    }
  ],
  "devex.no-tests": [
    {
      "language": "Any language",
      "files": [
        {
          "file": "src/total.ts",
          "change": " export const total = (prices: number[]): number => prices.reduce((sum, p) => sum + p, 0);"
        },
        {
          "file": "src/total.test.ts",
          "change": "+import { expect, it } from 'vitest';\n+import { total } from './total.js';\n+\n+it('adds what was ordered', () => {\n+  expect(total([5, 10])).toBe(15);\n+  expect(total([])).toBe(0);\n+});"
        }
      ]
    }
  ],
  "docs.missing-readme": [
    {
      "language": "Any project",
      "files": [
        {
          "file": "src/server.ts",
          "change": " export const shop = 'open';"
        },
        {
          "file": "README.md",
          "change": "+# Shop\n+\n+Takes orders and prints their receipts.\n+\n+    npm ci && npm start    # http://localhost:3000\n+    npm test\n+\n+It is deployed from `main` by the workflow in `.github/workflows/deploy.yml`."
        }
      ]
    }
  ],
  "docs.missing-security-policy": [
    {
      "language": "Any project",
      "files": [
        {
          "file": "README.md",
          "change": " # Shop\n \n Takes orders and prints their receipts."
        },
        {
          "file": "SECURITY.md",
          "change": "+# Security\n+\n+Report a vulnerability in private, with \"Report a vulnerability\" on the Security tab. We answer within three days.\n+Fixes go into the latest version."
        }
      ]
    }
  ],
  "docs.undocumented-env-vars": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/mail.ts",
          "change": " export const mailHost = process.env.SMTP_HOST ?? 'localhost';\n export const mailFrom = process.env.MAIL_FROM;"
        },
        {
          "file": ".env.example",
          "change": " # The server mail goes out through\n SMTP_HOST=smtp.example.com\n+# The address mail comes from; without it no mail is sent\n+MAIL_FROM=shop@example.com"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/mail.py",
          "change": " import os\n \n MAIL_HOST = os.environ.get(\"SMTP_HOST\", \"localhost\")\n MAIL_FROM = os.environ.get(\"MAIL_FROM\")"
        },
        {
          "file": ".env.example",
          "change": " # The server mail goes out through\n SMTP_HOST=smtp.example.com\n+# The address mail comes from; without it no mail is sent\n+MAIL_FROM=shop@example.com"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "mail.go",
          "change": " package main\n \n import \"os\"\n \n var mailHost = os.Getenv(\"SMTP_HOST\")\n var mailFrom = os.Getenv(\"MAIL_FROM\")"
        },
        {
          "file": ".env.example",
          "change": " # The server mail goes out through\n SMTP_HOST=smtp.example.com\n+# The address mail comes from; without it no mail is sent\n+MAIL_FROM=shop@example.com"
        }
      ]
    }
  ],
  "docs.unread-settings": [
    {
      "language": "Any language",
      "files": [
        {
          "file": ".env.example",
          "change": " SMTP_HOST=smtp.example.com\n-MAIL_SENDER=shop@example.com\n+MAIL_FROM=shop@example.com"
        },
        {
          "file": "src/mail.ts",
          "change": " export const mailHost = process.env.SMTP_HOST ?? 'localhost';\n export const mailFrom = process.env.MAIL_FROM;"
        }
      ]
    }
  ],
  "performance.blocking-work": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/server.ts",
          "change": "-import { readFileSync } from 'node:fs';\n+import { readFile } from 'node:fs/promises';\n import express from 'express';\n \n const app = express();\n \n-app.get('/terms', (_req, res) => {\n-  res.type('html').send(readFileSync('pages/terms.html', 'utf8'));\n+app.get('/terms', async (_req, res) => {\n+  res.type('html').send(await readFile('pages/terms.html', 'utf8'));\n });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/main.py",
          "change": "-import requests\n+import httpx\n from fastapi import FastAPI\n \n app = FastAPI()\n+client = httpx.AsyncClient(timeout=5)\n \n \n @app.get(\"/rates\")\n async def rates():\n-    return requests.get(\"https://rates.example.com/today\", timeout=5).json()\n+    answer = await client.get(\"https://rates.example.com/today\")\n+    return answer.json()"
        }
      ]
    }
  ],
  "performance.sequential-await-in-loop": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/export.ts",
          "change": "+import pLimit from 'p-limit';\n import { upload } from './storage.js';\n \n+const eightAtOnce = pLimit(8);\n+\n export async function uploadAll(files: string[]) {\n-  for (const file of files) {\n-    await upload(file);\n-  }\n+  await Promise.all(files.map((file) => eightAtOnce(() => upload(file))));\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/export.py",
          "change": "+import asyncio\n+\n from app.storage import upload\n \n+EIGHT_AT_ONCE = asyncio.Semaphore(8)\n \n-async def upload_all(files: list[str]) -> None:\n-    for file in files:\n+\n+async def bounded(file: str) -> None:\n+    async with EIGHT_AT_ONCE:\n         await upload(file)\n+\n+\n+async def upload_all(files: list[str]) -> None:\n+    await asyncio.gather(*(bounded(file) for file in files))"
        }
      ]
    }
  ],
  "reliability.client-function-called-on-server": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "app/format.ts",
          "change": "-'use client';\n-\n export function price(cents: number) {\n   return `${(cents / 100).toFixed(2)} €`;\n }"
        },
        {
          "file": "app/page.tsx",
          "change": " import { price } from './format';\n \n export default function Page() {\n   return <main>From {price(1990)}</main>;\n }"
        }
      ]
    }
  ],
  "reliability.defect-prone-file": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/totals.ts",
          "change": " export const total = (lines: Array<{ price: number; quantity: number }>): number =>\n   Math.round(lines.reduce((sum, l) => sum + l.price * l.quantity, 0) * 100) / 100;"
        },
        {
          "file": "src/totals.test.ts",
          "change": "+import { expect, it } from 'vitest';\n+import { total } from './totals.js';\n+\n+it('is right to the cent', () => {\n+  expect(total([{ price: 1.005, quantity: 1 }, { price: 0.1, quantity: 3 }])).toBe(1.31);\n+});"
        }
      ],
      "history": "Ana, 7 commits, the last 5 days ago: fix: the total is wrong by a cent\n  src/totals.ts\nBen, 1 commit, the last 20 days ago: fix: a page of the catalog is empty\n  src/catalog/page-{1..12}.ts",
      "later": "100 days later\nAna, 2 commits, the last 1 day ago: feat: totals by month\n  src/months.ts"
    }
  ],
  "reliability.fix-missed-copy": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/invoice.ts",
          "change": "-export function invoiceNumber(year: number, last: string | undefined) {\n-  const prefix = `INV-${year}-`;\n-  const known = last?.startsWith(prefix) ? last : undefined;\n-  const digits = known?.slice(prefix.length) ?? '0';\n-  const next = Number.parseInt(digits, 10) + 1;\n-  if (Number.isNaN(next)) {\n-    throw new Error(`not a number we gave: ${last}`);\n-  }\n-  const written = String(next).padStart(6, '0');\n-  return prefix + written;\n-}\n+export { nextNumber as invoiceNumber } from './numbers.js';"
        },
        {
          "file": "src/credit-note.ts",
          "change": "-export function creditNoteNumber(year: number, last: string | undefined) {\n-  const prefix = `INV-${year}-`;\n-  const known = last?.startsWith(prefix) ? last : undefined;\n-  const digits = known?.slice(prefix.length) ?? '0';\n-  const next = Number.parseInt(digits) + 1;\n-  if (Number.isNaN(next)) {\n-    throw new Error(`not a number we gave: ${last}`);\n-  }\n-  const written = String(next).padStart(6, '0');\n-  return prefix + written;\n-}\n+export { nextNumber as creditNoteNumber } from './numbers.js';"
        },
        {
          "file": "src/numbers.ts",
          "change": "+/** The number after the last one given in a year: `INV-2026-000042`. */\n+export function nextNumber(year: number, last: string | undefined) {\n+  const prefix = `INV-${year}-`;\n+  const known = last?.startsWith(prefix) ? last : undefined;\n+  const digits = known?.slice(prefix.length) ?? '0';\n+  const next = Number.parseInt(digits, 10) + 1;\n+  if (Number.isNaN(next)) {\n+    throw new Error(`not a number we gave: ${last}`);\n+  }\n+  const written = String(next).padStart(6, '0');\n+  return prefix + written;\n+}"
        }
      ],
      "history": "Ana, 1 commit, the last 9 days ago: fix: a number that begins with zeros is read as decimal\n  src/invoice.ts"
    }
  ],
  "reliability.http-call-without-timeout": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/rates.ts",
          "change": " export async function rates() {\n-  const answer = await fetch('https://rates.example.com/today');\n+  const answer = await fetch('https://rates.example.com/today', { signal: AbortSignal.timeout(5_000) });\n   if (!answer.ok) throw new Error(`the rates answered ${answer.status}`);\n   return answer.json();\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/rates.py",
          "change": " import requests\n \n \n def rates():\n-    answer = requests.get(\"https://rates.example.com/today\")\n+    answer = requests.get(\"https://rates.example.com/today\", timeout=5)\n     answer.raise_for_status()\n     return answer.json()"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "rates.go",
          "change": " package main\n \n-import \"net/http\"\n+import (\n+\t\"net/http\"\n+\t\"time\"\n+)\n \n+var client = &http.Client{Timeout: 5 * time.Second}\n+\n func rates() (*http.Response, error) {\n-\treturn http.Get(\"https://rates.example.com/today\")\n+\treturn client.Get(\"https://rates.example.com/today\")\n }"
        }
      ]
    }
  ],
  "reliability.silent-wait": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/ready.ts",
          "change": " import { isReady } from './db.js';\n \n export async function waitForDatabase() {\n   for (let i = 0; i < 30; i++) {\n-    if (await isReady()) break;\n+    if (await isReady()) return;\n     await new Promise((resolve) => setTimeout(resolve, 1_000));\n   }\n+  throw new Error('the database was not ready after 30 seconds');\n }"
        }
      ]
    }
  ],
  "reliability.swallowed-error": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/receipt.ts",
          "change": " import { send } from './mail.js';\n \n export async function sendReceipt(order: { id: string; email: string }) {\n   try {\n     await send(order.email, `Your order ${order.id}`);\n-  } catch {}\n+  } catch (error) {\n+    console.error('the receipt was not sent', { order: order.id, error });\n   }\n+}"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/receipt.py",
          "change": "+import logging\n+\n from app.mail import send\n \n+log = logging.getLogger(__name__)\n \n+\n def send_receipt(order: dict) -> None:\n     try:\n         send(order[\"email\"], f\"Your order {order['id']}\")\n     except Exception:\n-        pass\n+        log.exception(\"the receipt of order %s was not sent\", order[\"id\"])"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "receipt.go",
          "change": " package main\n \n-import \"os\"\n+import (\n+\t\"fmt\"\n+\t\"os\"\n+)\n \n func saveReceipt(path string, text []byte) error {\n-\terr := os.WriteFile(path, text, 0o600)\n-\tif err != nil {\n+\tif err := os.WriteFile(path, text, 0o600); err != nil {\n+\t\treturn fmt.Errorf(\"the receipt was not saved: %w\", err)\n \t}\n \treturn nil\n }"
        }
      ]
    }
  ],
  "security.container-runs-as-root": [
    {
      "language": "Dockerfile",
      "files": [
        {
          "file": "Dockerfile",
          "change": " FROM node:22.12-slim\n WORKDIR /app\n COPY . .\n RUN npm ci --omit=dev\n+USER node\n CMD [\"node\", \"server.js\"]"
        }
      ]
    }
  ],
  "security.dynamic-code-evaluation": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/filter.ts",
          "change": "+const RULES: Record<string, (order: { total: number }) => boolean> = {\n+  large: (order) => order.total > 1_000,\n+  free: (order) => order.total === 0,\n+};\n+\n export function matches(rule: string, order: { total: number }): boolean {\n-  return eval(rule);\n+  return RULES[rule]?.(order) ?? false;\n }"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/filter.py",
          "change": "+RULES = {\n+    \"large\": lambda order: order[\"total\"] > 1_000,\n+    \"free\": lambda order: order[\"total\"] == 0,\n+}\n+\n+\n def matches(rule: str, order: dict) -> bool:\n-    return eval(rule, {\"order\": order})\n+    return rule in RULES and RULES[rule](order)"
        }
      ]
    }
  ],
  "security.hardcoded-credential": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/mail.ts",
          "change": " import { createTransport } from 'nodemailer';\n \n export const mail = createTransport({\n   host: 'smtp.example.com',\n-  auth: { user: 'shop', password: 'Vq8#rT2!xLm9pZ4w' },\n+  auth: { user: 'shop', password: process.env.SMTP_PASSWORD },\n });"
        }
      ]
    },
    {
      "language": "Configuration",
      "files": [
        {
          "file": "compose.yml",
          "change": " services:\n   api:\n     build: .\n     environment:\n-      DATABASE_URL: postgres://shop:Vq8-rT2xLm9pZ4w@db:5432/shop\n+      DATABASE_URL: postgres://shop:${DB_PASSWORD:?}@db:5432/shop\n     depends_on: [db]\n   db:\n     image: postgres:17.6\n     environment:\n       POSTGRES_USER: shop\n-      POSTGRES_PASSWORD: Vq8-rT2xLm9pZ4w\n+      POSTGRES_PASSWORD: ${DB_PASSWORD:?}"
        }
      ]
    }
  ],
  "security.html-injection": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/Comment.tsx",
          "change": "+import DOMPurify from 'isomorphic-dompurify';\n+\n export function Comment({ html }: { html: string }) {\n-  return <article dangerouslySetInnerHTML={{ __html: html }} />;\n+  return <article dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;\n }"
        }
      ]
    }
  ],
  "security.insecure-random-token": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/invite.ts",
          "change": "+import { randomBytes } from 'node:crypto';\n+\n export function invite(email: string) {\n-  const token = Math.random().toString(36).slice(2);\n+  const token = randomBytes(32).toString('base64url');\n   return { email, link: `https://shop.example.com/join?token=${token}` };\n }"
        }
      ]
    }
  ],
  "security.privileged-query-from-request": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "app/api/files/route.ts",
          "change": "-import { createClient } from '@supabase/supabase-js';\n-\n-const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);\n+import { createServerClient } from '@supabase/ssr';\n+import { cookies } from 'next/headers';\n \n export async function DELETE(request: Request) {\n   const { id } = await request.json();\n-  await admin.from('files').delete().eq('id', id);\n+  // The signed-in person's own client: row-level security decides which files are theirs\n+  const jar = await cookies();\n+  const db = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { cookies: { getAll: () => jar.getAll() } });\n+  await db.from('files').delete().eq('id', id);\n   return new Response(null, { status: 204 });\n }"
        }
      ]
    }
  ],
  "security.request-chooses-server-url": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/preview.ts",
          "change": " import express from 'express';\n \n const app = express();\n+const ALLOWED_HOSTS = new Set(['docs.example.com', 'blog.example.com']);\n \n app.get('/preview', async (req, res) => {\n-  const page = await fetch(String(req.query.url), { signal: AbortSignal.timeout(5_000) });\n+  const url = new URL(String(req.query.url));\n+  if (!ALLOWED_HOSTS.has(url.hostname)) return res.status(400).send('Only our own sites can be previewed.');\n+  const page = await fetch(url, { signal: AbortSignal.timeout(5_000) });\n   res.type('html').send(await page.text());\n });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/preview.py",
          "change": "+from urllib.parse import urlparse\n+\n import httpx\n-from fastapi import FastAPI\n+from fastapi import FastAPI, HTTPException\n \n app = FastAPI()\n+ALLOWED_HOSTS = {\"docs.example.com\", \"blog.example.com\"}\n \n \n @app.get(\"/preview\")\n def preview(url: str):\n+    if urlparse(url).hostname not in ALLOWED_HOSTS:\n+        raise HTTPException(400, \"Only our own sites can be previewed.\")\n     return httpx.get(url, timeout=5).text"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "preview.go",
          "change": " package main\n \n import (\n \t\"io\"\n \t\"net/http\"\n+\t\"net/url\"\n \t\"time\"\n )\n \n var client = &http.Client{Timeout: 5 * time.Second}\n+var allowedHosts = map[string]bool{\"docs.example.com\": true, \"blog.example.com\": true}\n \n func preview(w http.ResponseWriter, r *http.Request) {\n-\tpage, err := client.Get(r.URL.Query().Get(\"url\"))\n+\ttarget, err := url.Parse(r.URL.Query().Get(\"url\"))\n+\tif err != nil || !allowedHosts[target.Hostname()] {\n+\t\thttp.Error(w, \"only our own sites can be previewed\", http.StatusBadRequest)\n+\t\treturn\n+\t}\n+\tpage, err := client.Get(target.String())\n \tif err != nil {\n \t\thttp.Error(w, \"the page could not be read\", http.StatusBadGateway)\n \t\treturn\n \t}\n \tdefer page.Body.Close()\n \tio.Copy(w, page.Body)\n }\n \n func main() {\n \thttp.HandleFunc(\"GET /preview\", preview)\n }"
        }
      ]
    }
  ],
  "security.shell-command-from-input": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/thumbnail.ts",
          "change": "-import { exec } from 'node:child_process';\n-import { promisify } from 'node:util';\n-\n-const run = promisify(exec);\n-\n-export const thumbnail = (file: string) => run(`convert ${file} -resize 200x200 ${file}.thumb.png`);\n+import { execFile } from 'node:child_process';\n+import { promisify } from 'node:util';\n+\n+const run = promisify(execFile);\n+\n+export const thumbnail = (file: string) => run('convert', [file, '-resize', '200x200', `${file}.thumb.png`]);"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/thumbnail.py",
          "change": " import subprocess\n \n \n def thumbnail(file: str) -> None:\n-    subprocess.run(f\"convert {file} -resize 200x200 {file}.thumb.png\", shell=True, check=True)\n+    subprocess.run([\"convert\", file, \"-resize\", \"200x200\", f\"{file}.thumb.png\"], check=True)"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "thumbnail.go",
          "change": " package main\n \n import (\n \t\"net/http\"\n \t\"os/exec\"\n )\n \n func thumbnail(w http.ResponseWriter, r *http.Request) {\n \tfile := r.URL.Query().Get(\"file\")\n-\tif err := exec.CommandContext(r.Context(), \"sh\", \"-c\", \"convert \"+file+\" -resize 200x200 out.png\").Run(); err != nil {\n+\tif err := exec.CommandContext(r.Context(), \"convert\", file, \"-resize\", \"200x200\", \"out.png\").Run(); err != nil {\n \t\thttp.Error(w, \"the image could not be made\", http.StatusInternalServerError)\n \t}\n }\n \n func main() {\n \thttp.HandleFunc(\"GET /thumbnail\", thumbnail)\n }"
        }
      ]
    }
  ],
  "security.sql-built-from-input": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/orders.ts",
          "change": " import express from 'express';\n import { Pool } from 'pg';\n \n const app = express();\n const db = new Pool();\n \n app.get('/orders', async (req, res) => {\n-  const { rows } = await db.query(`select id, total from orders where customer = '${req.query.customer}'`);\n+  const { rows } = await db.query('select id, total from orders where customer = $1', [req.query.customer]);\n   res.json(rows);\n });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/orders.py",
          "change": " import psycopg\n from flask import Flask, request\n \n app = Flask(__name__)\n db = psycopg.connect()\n \n \n @app.get(\"/orders\")\n def orders():\n-    rows = db.execute(f\"select id, total from orders where customer = '{request.args['customer']}'\")\n+    rows = db.execute(\"select id, total from orders where customer = %s\", (request.args[\"customer\"],))\n     return list(rows)"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "orders.go",
          "change": " package main\n \n import (\n \t\"database/sql\"\n \t\"net/http\"\n )\n \n var db *sql.DB\n \n func orders(w http.ResponseWriter, r *http.Request) {\n-\trows, err := db.QueryContext(r.Context(), \"select id, total from orders where customer = '\"+r.URL.Query().Get(\"customer\")+\"'\")\n+\trows, err := db.QueryContext(r.Context(), \"select id, total from orders where customer = $1\", r.URL.Query().Get(\"customer\"))\n \tif err != nil {\n \t\thttp.Error(w, \"the orders could not be read\", http.StatusInternalServerError)\n \t\treturn\n \t}\n \tdefer rows.Close()\n \twriteOrders(w, rows)\n }\n \n func main() {\n \thttp.HandleFunc(\"GET /orders\", orders)\n }"
        }
      ]
    }
  ],
  "security.tls-verification-disabled": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/ledger.ts",
          "change": "+import { readFileSync } from 'node:fs';\n import https from 'node:https';\n \n-export const ledger = new https.Agent({ rejectUnauthorized: false });\n+export const ledger = new https.Agent({ ca: readFileSync('/etc/ssl/ledger-ca.pem') });"
        }
      ]
    },
    {
      "language": "Python",
      "files": [
        {
          "file": "app/ledger.py",
          "change": " import requests\n \n \n def entries():\n-    return requests.get(\"https://ledger.internal/entries\", timeout=5, verify=False).json()\n+    return requests.get(\"https://ledger.internal/entries\", timeout=5, verify=\"/etc/ssl/ledger-ca.pem\").json()"
        }
      ]
    },
    {
      "language": "Go",
      "files": [
        {
          "file": "ledger.go",
          "change": " package main\n \n import (\n \t\"crypto/tls\"\n+\t\"crypto/x509\"\n \t\"net/http\"\n \t\"time\"\n )\n \n-var ledger = &http.Client{\n+func ledger(ca []byte) *http.Client {\n+\troots := x509.NewCertPool()\n+\troots.AppendCertsFromPEM(ca)\n+\treturn &http.Client{\n \t\tTimeout:   5 * time.Second,\n-\tTransport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}},\n+\t\tTransport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}},\n \t}\n+}"
        }
      ]
    }
  ],
  "security.unpinned-base-image": [
    {
      "language": "Dockerfile",
      "files": [
        {
          "file": "Dockerfile",
          "change": "-FROM node:latest\n+FROM node:22.12-slim\n WORKDIR /app\n COPY . .\n USER node\n CMD [\"node\", \"server.js\"]"
        }
      ]
    }
  ],
  "security.unpinned-ci-actions": [
    {
      "language": "GitHub Actions",
      "files": [
        {
          "file": ".github/workflows/ci.yml",
          "change": " name: CI\n on: pull_request\n jobs:\n   test:\n     runs-on: ubuntu-latest\n     steps:\n       - uses: actions/checkout@v5\n-      - uses: some-team/setup-tool@main\n+      - uses: some-team/setup-tool@3f2b0c9d8e7a6f5b4c3d2e1f0a9b8c7d6e5f4a3b # v2.4.1\n       - run: npm ci && npm test"
        }
      ]
    }
  ],
  "ux.anchor-without-href": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/Footer.tsx",
          "change": "-export const Footer = ({ showTerms }: { showTerms: () => void }) => <footer><a onClick={showTerms}>Terms</a></footer>;\n+export const Footer = ({ showTerms }: { showTerms: () => void }) => <footer><button type=\"button\" onClick={showTerms}>Terms</button></footer>;"
        }
      ]
    }
  ],
  "ux.click-handler-not-keyboard-accessible": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/Menu.tsx",
          "change": "-export const Menu = ({ open }: { open: () => void }) => <div className=\"menu\" onClick={open}>Menu</div>;\n+export const Menu = ({ open }: { open: () => void }) => <button type=\"button\" className=\"menu\" onClick={open}>Menu</button>;"
        }
      ]
    }
  ],
  "ux.image-without-alt": [
    {
      "language": "TypeScript",
      "files": [
        {
          "file": "src/Product.tsx",
          "change": " export const Product = ({ name, photo }: { name: string; photo: string }) => (\n-  <figure><img src={photo} /><figcaption>{name}</figcaption></figure>\n+  <figure><img src={photo} alt={`${name}, seen from the front`} /><figcaption>{name}</figcaption></figure>\n );"
        }
      ]
    }
  ]
};
