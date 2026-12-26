# `dependency.version-drift`

## npm

As found, in `apps/web/package.json`:

```json
{ "name": "web", "version": "1.0.0", "private": true, "dependencies": { "zod": "^3.25.0" } }
```

As found, in `apps/api/package.json`:

```json
{ "name": "api", "version": "1.0.0", "private": true, "dependencies": { "zod": "^4.1.0" } }
```

As advised, in `apps/web/package.json`:

```json
{ "name": "web", "version": "1.0.0", "private": true, "dependencies": { "zod": "^4.1.0" } }
```

Beside it, `package.json`:

```json
{ "name": "shop", "private": true, "workspaces": ["apps/*"] }
```
