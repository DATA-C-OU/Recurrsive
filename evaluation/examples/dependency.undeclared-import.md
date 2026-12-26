# `dependency.undeclared-import`

## TypeScript

As found, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "express": "5.2.0" } }
```

As advised, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "cookie": "1.1.1", "express": "5.2.0" } }
```

As found, in `src/session.ts`:

```ts
// cookie is there only because express needs it
import { parse } from 'cookie';
import express from 'express';

export const app = express();
export const session = (header: string) => parse(header)['session'];
```
