# `dependency.unused-runtime-dependency`

## TypeScript

As found, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "express": "5.2.0", "moment": "2.30.1" } }
```

As advised, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "express": "5.2.0" } }
```

Beside it, `src/server.ts`:

```ts
import express from 'express';

express().listen(3000);
```
