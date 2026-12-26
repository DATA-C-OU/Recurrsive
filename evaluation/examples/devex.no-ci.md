# `devex.no-ci`

## Any project

As found, in `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "scripts": { "test": "vitest run" } }
```

Beside it, `src/part-{1..12}.ts`:

```ts
export const part = {n};
```

As advised, in `.github/workflows/ci.yml`:

```yaml
name: CI
on: pull_request
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm test
```
