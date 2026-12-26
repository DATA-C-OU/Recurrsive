# `security.unpinned-ci-actions`

## GitHub Actions

As found, in `.github/workflows/ci.yml`:

```yaml
name: CI
on: pull_request
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: some-team/setup-tool@main
      - run: npm ci && npm test
```

As advised:

```yaml
name: CI
on: pull_request
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: some-team/setup-tool@3f2b0c9d8e7a6f5b4c3d2e1f0a9b8c7d6e5f4a3b # v2.4.1
      - run: npm ci && npm test
```
