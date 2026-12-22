"""Every construct the grammar names a field for, and the ones the reader passes over most.

Read by python-tree.test.ts, which compares the reader's tree with the parser's.
"""
from __future__ import annotations

import asyncio
import os.path as osp
from dataclasses import dataclass, field as dataclass_field
from typing import Any, Generic, TypeVar

from . import sibling
from ..package import module as renamed, other

T = TypeVar("T")
LIMIT: int = 3
total = count = 0
first, *rest = [1, 2, 3]
type Pair[K, V] = tuple[K, V]


def plain(a, b=1, *args, key: str = "k", **kwargs) -> dict[str, Any]:
    """A function with every kind of parameter."""
    global total
    total += a
    return {"a": a, "b": b, **kwargs, "rest": [*args], key: None}


def generic[T: (int, str), *Ts, **P](value: T, /, other: T | None = None, *, strict: bool = False) -> T:
    return value if other is None or not strict else other


@dataclass(frozen=True)
class Point(Generic[T]):
    x: T
    y: T = dataclass_field(default=None)

    @property
    def size(self) -> float:
        return (self.x ** 2 + self.y ** 2) ** 0.5

    @staticmethod
    def origin() -> "Point[int]":
        return Point(0, 0)

    def __matmul__(self, other):
        return self.x @ other.x


class Box[T](Point[T], metaclass=type):
    pass


async def gather_all(session, urls: list[str]):
    results = []
    async with session.get(urls[0]) as response, session.lock:
        body = await response.text()
    async for chunk in session.stream(urls[-1]):
        results.append(chunk)
    for index, url in enumerate(urls):
        if not url:
            continue
        elif url.startswith("#"):
            break
        else:
            results.append(await session.get(url, timeout=LIMIT))
    else:
        results.clear()
    return [r async for r in session.iter()] or await asyncio.gather(*results)


def control(value, mapping):
    while (n := len(mapping)) > 0 and value not in mapping:
        mapping.popitem()
    else:
        n = -1
    try:
        value = int(value)
    except (TypeError, ValueError) as error:
        raise RuntimeError(f"bad value {value!r:>10} in {mapping=}") from error
    else:
        value <<= 1
    finally:
        del mapping
    try:
        mapping = {}
    except* OSError:
        pass
    assert value >= 0, "negative"
    with open(osp.join("a", "b")) as handle:
        lines = handle.read().splitlines()[1:-1:2]
    match value:
        case 0 | 1:
            kind = "small"
        case int(n) if n > 10:
            kind = "large"
        case [x, y, *others]:
            kind = "list"
        case {"key": found, **more}:
            kind = "map"
        case Point(x=0, y=0) as origin:
            kind = "origin"
        case _:
            kind = "other"
    return kind, lines, n


def expressions(a, b, items):
    def inner():
        nonlocal a
        a = -a
        return a

    squares = {x: x * x for x in items if x % 2 == 0}
    unique = {x for row in items for x in row}
    lazy = (x for x in items)
    pick = (lambda x, y=2: x + y)(a)
    chained = a < b <= pick != 0 and a is not None or b in items
    sliced = items[0], items[1:], items[::2], items[a][b]
    text = "plain" "joined" f"{a:{b}.2f} and {inner()!s}" + b"bytes".decode() + r"raw\d"
    ternary = a if a > b else b
    await_free = not a, ~b, +a
    print(text, sep="", end="\n", file=None)
    yield from lazy
    value = yield
    return squares, unique, chained, sliced, ternary, await_free, value, ...


if __name__ == "__main__":
    import sys as system

    system.exit(control(*system.argv[1:3]))
