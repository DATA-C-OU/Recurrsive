# @recurrsive/tools

What can be asked of a Recurrsive server, as tools: what is open and why, where
it is in the code, how a project moved, and the team's decisions. One
definition of each, for the agents that come through MCP and for the assistant
a person asks.

## Using it

Part of every release of `@recurrsive/mcp`, at its version: it is a package so
that it installs. Its API serves the packages of this repository and is not a
stable interface: any release may change it.

## Usage

```typescript
import { askThrough, serverTools, through } from '@recurrsive/tools';
import { connectionFrom } from '@recurrsive/client';

// Asked over the network, as whoever is signed in on this computer
askThrough(() => connectionFrom({ program: 'my-program' }));
const tools = serverTools();
const inbox = tools.find((tool) => tool.name === 'get_inbox')!;
await inbox.run({ project: 'my-app' });

// Or over a connection of its own, as somebody
await through({ address: 'here', as: 'person', send }, () => inbox.run({}));
```

## What a tool is

- **Its input is exactly the arguments it declares.** One it does not take is
  refused by name, never dropped.
- **It says what it does**: `reads`, `writes` or `removes`, the role it needs,
  and whether it reaches a service beyond the server.
- **One about a project takes `project`**; left out, it is the one the
  connection is for, or the server's only one.
- **It answers text**: JSON, or a sentence that says what went wrong and what
  to do about it.

A connection is the server's address, how a request reaches it and as whom. There
is none unless a program says which: one on a person's computer has that
computer's (`@recurrsive/client`: the server and the sign-in `recurrsive login`
kept, or what the environment names), and a server gives each piece of work its
own.

## On an MCP server

`@recurrsive/tools/mcp` puts them on one, with the resources and the prompts
that go with them: `createRemoteServer(may)` is what a Recurrsive server
offers at `/mcp` to whoever has a role, and `@recurrsive/mcp` adds the same to
its own.

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/tools

# Build
pnpm build --filter @recurrsive/tools

# Lint
pnpm lint --filter @recurrsive/tools
```

## License

[Apache-2.0](../../LICENSE)
