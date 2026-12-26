# `data.failed-read-saved-over`

## TypeScript

As found, in `src/settings.ts`:

```ts
import { readFile, writeFile } from 'node:fs/promises';

const FILE = 'data/settings.json';

async function load(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    return {};
  }
}

export async function save(name: string, value: string) {
  const settings = await load();
  settings[name] = value;
  await writeFile(FILE, JSON.stringify(settings));
}
```

As advised:

```ts
import { readFile, rename, writeFile } from 'node:fs/promises';

const FILE = 'data/settings.json';

async function load(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

export async function save(name: string, value: string) {
  const settings = await load();
  settings[name] = value;
  await writeFile(`${FILE}.new`, JSON.stringify(settings));
  await rename(`${FILE}.new`, FILE);
}
```

## Python

As found, in `app/settings.py`:

```python
import json

FILE = "data/settings.json"


def load() -> dict:
    try:
        with open(FILE) as f:
            return json.load(f)
    except Exception:
        return {}


def save(name: str, value: str) -> None:
    settings = load()
    settings[name] = value
    with open(FILE, "w") as f:
        json.dump(settings, f)
```

As advised:

```python
import json
import os

FILE = "data/settings.json"


def load() -> dict:
    try:
        with open(FILE) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def save(name: str, value: str) -> None:
    settings = load()
    settings[name] = value
    with open(f"{FILE}.new", "w") as f:
        json.dump(settings, f)
    os.replace(f"{FILE}.new", FILE)
```
