# API reference

The API description is generated from the routes the server actually
registers, so it cannot drift from the code:

- `GET /api/v1/openapi.json`: OpenAPI 3 document. Each operation carries
  `x-required-role` (public, viewer, analyst or admin).
- `GET /api/docs`: Swagger UI over the same document.

Authentication: `Authorization: Bearer <token>`, where the token is a session
token from `POST /api/v1/auth/login` (or SSO) or an API key created by an admin
at `POST /api/v1/api-keys`. Request bodies are validated against JSON schemas.
Unknown fields are rejected with `400 { error, message }`.

Private repositories: `PUT /api/v1/git-credentials/:host` with
`{ token, username? }` (admin) stores an encrypted read-only token used when
cloning `https://<host>/…`; `GET /api/v1/git-credentials` lists hosts, user
names and dates, never tokens; `DELETE` removes one.

Real-time progress: a WebSocket at `/ws` streams `analysis:*` and
`opportunity:updated` events.

Outbound webhooks (`/api/v1/webhooks`) deliver the events listed by
`GET /api/v1/webhooks/events`. Payloads are signed with HMAC-SHA256
(`X-Recurrsive-Signature: sha256=<hex>` over the raw body) when the webhook has a
secret. Each carries `X-Recurrsive-Event` and a delivery ID
(`X-Recurrsive-Delivery`) that stays the same across retries.
