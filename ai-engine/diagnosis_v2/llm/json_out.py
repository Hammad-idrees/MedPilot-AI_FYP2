"""Reads the JSON object a language model was asked to answer with (models often wrap it in ``` fences or add text).

Small models also run out of tokens mid-answer (MedGemma 4B looped, repeating one item until max_tokens), which
leaves the JSON unfinished. `parse_object` then repairs it: it cuts back to the last complete item and closes the
open brackets, so the complete part of the answer is still used. With `keys`, an object holding one of the
expected keys is preferred to a small inner piece (a lone {"text": ..., "cite": [1]} is not a review).
"""
from __future__ import annotations

import json
import re

_FENCE = re.compile(r"```(?:json)?\s*(.*?)(?:```|$)", re.DOTALL)
_CLOSE = {"{": "}", "[": "]"}
MAX_REPAIRS = 200


def _scan(candidate: str, start: int):
    """Yields (index, open-bracket stack after it) at every closing bracket outside strings; returns the end of the
    first complete object, or None if it never closes."""
    stack, in_string, escaped, ends = [], False, False, []
    for i in range(start, len(candidate)):
        ch = candidate[i]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch in "{[":
            stack.append(ch)
        elif ch in "}]":
            if not stack:
                break
            stack.pop()
            if not stack:
                return i, ends
            ends.append((i, list(stack)))
    return None, ends


def _repair(candidate: str, start: int, ends: list) -> dict | None:
    """Cuts an unfinished object back to its last complete item and closes the brackets still open."""
    for i, stack in reversed(ends[-MAX_REPAIRS:]):
        text = candidate[start:i + 1] + "".join(_CLOSE[b] for b in reversed(stack))
        try:
            value = json.loads(text)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    return None


def _objects(text: str):
    candidates = [m.group(1) for m in _FENCE.finditer(text)] + [text]
    for candidate in candidates:
        start = candidate.find("{")
        while start != -1:
            end, ends = _scan(candidate, start)
            if end is not None:
                try:
                    value = json.loads(candidate[start:end + 1])
                    if isinstance(value, dict):
                        yield value
                except json.JSONDecodeError:
                    pass
            else:
                repaired = _repair(candidate, start, ends)
                if repaired is not None:
                    yield repaired
                    break  # the rest of this candidate is inside the unfinished object
            start = candidate.find("{", start + 1)


def parse_object(text: str, keys: tuple[str, ...] | None = None) -> dict | None:
    """The first JSON object in the text (repaired if it was cut off). With keys: the first one holding any of them."""
    first = None
    for value in _objects(text):
        if keys is None or any(k in value for k in keys):
            return value
        first = first or value
    return None if keys else first
