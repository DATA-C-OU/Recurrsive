# `dependency.missing-lockfile`

## npm

As found, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "dependencies": { "express": "^5.2.0" } }
```

As advised, in `package-lock.json`:

```json
{
  "name": "shop", "version": "1.0.0", "lockfileVersion": 3,
  "packages": {
    "": { "name": "shop", "version": "1.0.0", "dependencies": { "express": "^5.2.0" } },
    "node_modules/express": { "version": "5.2.0" }
  }
}
```
