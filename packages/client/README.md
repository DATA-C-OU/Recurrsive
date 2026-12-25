# @recurrsive/client

How a program on a person's computer asks a Recurrsive server: which one, as
whom, about which project, and what a refusal means. The command line and the
program beside an agent are two of them, and share what `recurrsive login`
keeps: a person signs in once on a computer.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## Usage

```typescript
import { ApiError, apiOver, connectionFrom } from '@recurrsive/client';

// Asked under the program's own name, which the audit trail and the list of sessions show
const { apiGet } = apiOver(() => connectionFrom({ program: 'my-program' }));
try {
  const inbox = await apiGet('/api/v1/inbox');
} catch (err) {
  if (err instanceof ApiError) console.error(err.status, err.serverMessage);
}
```

## What it finds by itself

| | In this order |
|---|---|
| The server | the one named to the program, `RECURRSIVE_API_URL`, the one signed in to, `http://localhost:3000` |
| As whom | `RECURRSIVE_API_KEY`, `RECURRSIVE_API_TOKEN`, the sign-in |
| The project | `RECURRSIVE_PROJECT`; where the server has several and none is named, the one of the repository the program runs in |

- **The sign-in** is `~/.recurrsive/config`, readable by its person alone. It is
  sent only to the server that gave it, and traded for the next before it ends,
  once for however many questions are asked at a time.
- **A wait covers the whole answer**: 30 seconds, or for an answer told as it is
  made, 30 seconds of silence.
- **A connection is what carries a request.** The one made here goes over the
  network; the server makes its own to ask its routes as the person it acts for,
  and everything above it is the same.

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/client

# Build
pnpm build --filter @recurrsive/client

# Lint
pnpm lint --filter @recurrsive/client
```

## License

[Apache-2.0](../../LICENSE)
