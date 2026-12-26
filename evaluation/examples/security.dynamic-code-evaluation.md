# `security.dynamic-code-evaluation`

## TypeScript

As found, in `src/filter.ts`:

```ts
export function matches(rule: string, order: { total: number }): boolean {
  return eval(rule);
}
```

As advised:

```ts
const RULES: Record<string, (order: { total: number }) => boolean> = {
  large: (order) => order.total > 1_000,
  free: (order) => order.total === 0,
};

export function matches(rule: string, order: { total: number }): boolean {
  return RULES[rule]?.(order) ?? false;
}
```

## Python

As found, in `app/filter.py`:

```python
def matches(rule: str, order: dict) -> bool:
    return eval(rule, {"order": order})
```

As advised:

```python
RULES = {
    "large": lambda order: order["total"] > 1_000,
    "free": lambda order: order["total"] == 0,
}


def matches(rule: str, order: dict) -> bool:
    return rule in RULES and RULES[rule](order)
```
