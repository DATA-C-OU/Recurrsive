# `security.shell-command-from-input`

## TypeScript

As found, in `src/thumbnail.ts`:

```ts
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(exec);

export const thumbnail = (file: string) => run(`convert ${file} -resize 200x200 ${file}.thumb.png`);
```

As advised:

```ts
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const thumbnail = (file: string) => run('convert', [file, '-resize', '200x200', `${file}.thumb.png`]);
```

## Python

As found, in `app/thumbnail.py`:

```python
import subprocess


def thumbnail(file: str) -> None:
    subprocess.run(f"convert {file} -resize 200x200 {file}.thumb.png", shell=True, check=True)
```

As advised:

```python
import subprocess


def thumbnail(file: str) -> None:
    subprocess.run(["convert", file, "-resize", "200x200", f"{file}.thumb.png"], check=True)
```

## Go

As found, in `thumbnail.go`:

```go
package main

import (
	"net/http"
	"os/exec"
)

func thumbnail(w http.ResponseWriter, r *http.Request) {
	file := r.URL.Query().Get("file")
	if err := exec.CommandContext(r.Context(), "sh", "-c", "convert "+file+" -resize 200x200 out.png").Run(); err != nil {
		http.Error(w, "the image could not be made", http.StatusInternalServerError)
	}
}

func main() {
	http.HandleFunc("GET /thumbnail", thumbnail)
}
```

As advised:

```go
package main

import (
	"net/http"
	"os/exec"
)

func thumbnail(w http.ResponseWriter, r *http.Request) {
	file := r.URL.Query().Get("file")
	if err := exec.CommandContext(r.Context(), "convert", file, "-resize", "200x200", "out.png").Run(); err != nil {
		http.Error(w, "the image could not be made", http.StatusInternalServerError)
	}
}

func main() {
	http.HandleFunc("GET /thumbnail", thumbnail)
}
```
