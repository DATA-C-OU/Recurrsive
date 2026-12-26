# `devex.ci-skips-tests`

## GitHub Actions

As found, in `.github/workflows/ci.yml`:

```yaml
name: CI
on: pull_request
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - run: npm ci
      - run: npm run build
```

As advised, in `.github/workflows/ci.yml`:

```yaml
name: CI
on: pull_request
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - run: npm ci
      - run: npm run build
      - run: npm test
```

Beside it, `src/total.test.ts`:

```ts
import { expect, it } from 'vitest';

it('adds', () => expect(1 + 1).toBe(2));
```

Beside it, `package.json`:

```json
{ "name": "shop", "version": "1.0.0", "private": true, "type": "module", "scripts": { "build": "tsc", "test": "vitest run" }, "devDependencies": { "vitest": "4.0.0" } }
```
